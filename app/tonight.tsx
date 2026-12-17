import { Link, Stack, router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BookCover } from '../components/BookCover';
import { confirmDialog, notify } from '../lib/alert';
import { getCurrentlyReading, getPagesLoggedSince, logProgress } from '../lib/db';
import { readableContentStyle } from '../lib/layout';
import { plural } from '../lib/format';
import { perfMark } from '../lib/perf';
import { parsePageEntry, startOfLocalDayIso } from '../lib/tonight';
import { useTheme, useThemedStyles, type ThemeColors } from '../lib/theme';
import type { Book } from '../lib/types';

type SavedNote = { delta: number; finished: boolean };

// Nightly quick log: every book in progress, type the page you reached, Save.
// Writes through logProgress() — the same single write path the Shelf's
// slider uses — so sessions, streaks, stats and auto-finish all stay correct.
export default function Tonight() {
  const db = useSQLiteContext();
  const styles = useThemedStyles(createStyles);
  const [books, setBooks] = useState<Book[] | null>(null);
  const [todayPages, setTodayPages] = useState<Map<number, number>>(new Map());
  const [saved, setSaved] = useState<Map<number, SavedNote>>(new Map());

  // Books finished here stay on screen (with their celebration and a rating
  // link) even though they are no longer "currently reading".
  const finishedHere = useRef<Map<number, Book>>(new Map());

  const refresh = useCallback(() => {
    Promise.all([getCurrentlyReading(db), getPagesLoggedSince(db, startOfLocalDayIso(new Date()))])
      .then(([reading, today]) => {
        const stillShown = [...finishedHere.current.values()].filter(
          (book) => !reading.some((current) => current.id === book.id)
        );
        setBooks([...reading, ...stillShown]);
        setTodayPages(today);
        perfMark('tonight:data-ready');
      })
      .catch(() => setBooks([]));
  }, [db]);

  useFocusEffect(refresh);

  const onSaved = useCallback(
    (book: Book, note: SavedNote) => {
      if (note.finished) finishedHere.current.set(book.id, book);
      setSaved((current) => new Map(current).set(book.id, note));
      refresh();
    },
    [refresh]
  );

  const totalTonight = [...saved.values()].reduce((sum, note) => sum + Math.max(0, note.delta), 0);

  function done() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[readableContentStyle, styles.content]}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen
        options={{
          title: 'Tonight',
          // Opened directly (evening deep link, bookmark) there is no history,
          // so offer the Shelf explicitly instead of a dead end.
          headerLeft: router.canGoBack()
            ? undefined
            : () => (
                <Pressable
                  onPress={() => router.replace('/')}
                  hitSlop={8}
                  style={styles.headerShelf}
                  accessibilityRole="button"
                  accessibilityLabel="Go to Shelf"
                >
                  <Text style={styles.headerShelfText}>‹ Shelf</Text>
                </Pressable>
              ),
        }}
      />
      {books === null ? (
        <ActivityIndicator style={styles.loading} />
      ) : books.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Nothing in progress</Text>
          <Text style={styles.emptyText}>
            Start a book from your shelf and it will show up here for nightly logging.
          </Text>
          <Link href="/" asChild>
            <Pressable style={styles.secondaryButton} accessibilityRole="button">
              <Text style={styles.secondaryButtonText}>Go to Shelf</Text>
            </Pressable>
          </Link>
        </View>
      ) : (
        <>
          <Text style={styles.intro}>Which page did you reach?</Text>
          {books.map((book) => (
            <TonightCard
              key={book.id}
              book={book}
              autoFocus={books.length === 1}
              todayPages={todayPages.get(book.id) ?? 0}
              saved={saved.get(book.id) ?? null}
              onSaved={onSaved}
            />
          ))}
          {saved.size > 0 && (
            <Pressable
              style={styles.doneButton}
              onPress={done}
              accessibilityRole="button"
              accessibilityLabel={`Done, ${plural(totalTonight, 'page')} logged tonight`}
            >
              <Text style={styles.doneText}>
                Done · {plural(totalTonight, 'page')} tonight
              </Text>
            </Pressable>
          )}
        </>
      )}
    </ScrollView>
  );
}

function TonightCard({
  book,
  autoFocus,
  todayPages,
  saved,
  onSaved,
}: {
  book: Book;
  autoFocus: boolean;
  todayPages: number;
  saved: SavedNote | null;
  onSaved: (book: Book, note: SavedNote) => void;
}) {
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  // A ref, not just state: a fast double tap must not insert two sessions.
  const inFlight = useRef(false);

  const entry = parsePageEntry(text, book.currentPage, book.totalPages);
  const canSave = !saving && (entry.kind === 'forward' || entry.kind === 'backwards');

  let hint = book.totalPages
    ? `${plural(book.totalPages - book.currentPage, 'page')} to go`
    : 'Page count unknown, set it on the book page';
  let hintStyle = styles.hint;
  if (entry.kind === 'invalid') {
    hint = entry.message;
    hintStyle = styles.hintError;
  } else if (entry.kind === 'same') {
    hint = 'Same page as before, nothing to log';
  } else if (entry.kind === 'backwards') {
    hint = `Moves you back ${plural(-entry.delta, 'page')} (a correction)`;
  } else if (entry.kind === 'forward') {
    hint = entry.finishes
      ? `+${plural(entry.delta, 'page')}, finishes the book 🎉`
      : `+${plural(entry.delta, 'page')}`;
    hintStyle = styles.hintGood;
  }

  async function write(page: number, delta: number) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const finished = await logProgress(db, book.id, book.currentPage, page);
      setText('');
      onSaved(book, { delta, finished });
    } catch {
      notify('Save failed', 'Your progress was not saved. Try again.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  function save() {
    if (entry.kind === 'forward') {
      void write(entry.page, entry.delta);
    } else if (entry.kind === 'backwards') {
      const { page, delta } = entry;
      confirmDialog(
        'Go back a few pages?',
        `${book.title} is on page ${book.currentPage}. Saving page ${page} records a correction of ${plural(-delta, 'page')}.`,
        'Save correction',
        () => void write(page, delta),
        false
      );
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <BookCover uri={book.coverUrl} title={book.title} style={styles.cover} />
        <View style={styles.cardBody}>
          <Text style={styles.title} numberOfLines={2}>
            {book.title}
          </Text>
          {!saved?.finished && (
            <Text style={styles.meta}>
              Page {book.currentPage}
              {book.totalPages ? ` of ${book.totalPages}` : ''}
              {todayPages > 0 ? ` · +${todayPages} today` : ''}
            </Text>
          )}
          {saved && (
            <Text style={styles.savedText} accessibilityLiveRegion="polite">
              {saved.finished
                ? `Finished 🎉 +${plural(saved.delta, 'page')}`
                : saved.delta >= 0
                  ? `Saved · +${plural(saved.delta, 'page')}`
                  : 'Saved correction'}
            </Text>
          )}
        </View>
      </View>
      {saved?.finished ? (
        <Link href={{ pathname: '/book/[id]', params: { id: String(book.id) } }} asChild>
          <Pressable style={styles.rateLink} accessibilityRole="button">
            <Text style={styles.rateLinkText}>Rate and review →</Text>
          </Pressable>
        </Link>
      ) : (
        <>
          <View style={styles.inputRow}>
            <TextInput
              value={text}
              onChangeText={(value) => setText(value.replace(/[^0-9]/g, ''))}
              placeholder={String(book.currentPage)}
              placeholderTextColor={colors.textDim}
              keyboardType="number-pad"
              inputMode="numeric"
              returnKeyType="done"
              onSubmitEditing={save}
              autoFocus={autoFocus}
              maxLength={5}
              style={styles.input}
              accessibilityLabel={`Page reached in ${book.title}`}
              accessibilityHint={`Currently on page ${book.currentPage}`}
            />
            <Pressable
              style={[styles.saveButton, !canSave && styles.saveButtonDisabled]}
              onPress={save}
              disabled={!canSave}
              accessibilityRole="button"
              accessibilityLabel={`Save page for ${book.title}`}
              accessibilityState={{ disabled: !canSave, busy: saving }}
            >
              {saving ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={styles.saveText}>Save</Text>
              )}
            </Pressable>
          </View>
          <Text style={hintStyle}>{hint}</Text>
        </>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 16, paddingBottom: 48 },
    loading: { marginTop: 48 },
    headerShelf: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
    headerShelfText: { color: colors.text, fontSize: 16, fontWeight: '600' },
    intro: {
      color: colors.textDim,
      fontSize: 13,
      fontWeight: '700',
      letterSpacing: 1.2,
      textTransform: 'uppercase',
      marginBottom: 12,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: 14,
      padding: 14,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardTop: { flexDirection: 'row' },
    cover: { width: 56, height: 84, borderRadius: 6 },
    cardBody: { flex: 1, marginLeft: 12, justifyContent: 'center' },
    title: { color: colors.text, fontSize: 17, fontWeight: '700' },
    meta: { color: colors.textDim, fontSize: 14, marginTop: 4 },
    savedText: { color: colors.green, fontSize: 14, fontWeight: '700', marginTop: 6 },
    inputRow: { flexDirection: 'row', marginTop: 14, gap: 10 },
    input: {
      flex: 1,
      // Web inputs have an intrinsic width (size=20); let flex shrink them.
      flexBasis: 0,
      minWidth: 0,
      minHeight: 52,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.bg,
      color: colors.text,
      // 16px+ stops iOS Safari from zooming the page when the field is focused.
      fontSize: 22,
      fontWeight: '700',
      paddingHorizontal: 14,
    },
    saveButton: {
      minWidth: 96,
      minHeight: 52,
      borderRadius: 10,
      backgroundColor: colors.green,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 18,
    },
    saveButtonDisabled: { opacity: 0.4 },
    saveText: { color: colors.onAccent, fontSize: 17, fontWeight: '700' },
    rateLink: {
      minHeight: 44,
      marginTop: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rateLinkText: { color: colors.text, fontSize: 15, fontWeight: '600' },
    hint: { color: colors.textDim, fontSize: 13, marginTop: 8 },
    hintGood: { color: colors.green, fontSize: 13, fontWeight: '600', marginTop: 8 },
    hintError: { color: colors.danger, fontSize: 13, fontWeight: '600', marginTop: 8 },
    doneButton: {
      minHeight: 52,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.green,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 8,
    },
    doneText: { color: colors.green, fontSize: 16, fontWeight: '700' },
    empty: { alignItems: 'center', paddingTop: 48 },
    emptyTitle: { color: colors.text, fontSize: 20, fontWeight: '700' },
    emptyText: {
      color: colors.textDim,
      fontSize: 15,
      lineHeight: 22,
      textAlign: 'center',
      marginTop: 8,
      maxWidth: 320,
    },
    secondaryButton: {
      minHeight: 44,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 18,
      justifyContent: 'center',
      marginTop: 18,
    },
    secondaryButtonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  });
