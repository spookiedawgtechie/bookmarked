import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { confirmDialog, notify } from '../lib/alert';
import { logProgress } from '../lib/db';
import { plural } from '../lib/format';
import { parsePageEntry } from '../lib/tonight';
import { useThemedStyles, type ThemeColors } from '../lib/theme';
import type { Book } from '../lib/types';
import { BookCover } from './BookCover';

export type LogResult = { book: Book; page: number; delta: number; finished: boolean };

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'] as const;
const MAX_DIGITS = 5;

/**
 * Bottom sheet with an in-app number pad: type the page you reached, Save.
 * A fixed pad (instead of the system keyboard) keeps the layout still in an
 * iOS Home Screen web app, where the keyboard pushes the page around.
 * Writes only through logProgress(), the app's single page-write path.
 */
export function LogSheet({
  book,
  onClose,
  onSaved,
}: {
  book: Book | null;
  onClose: () => void;
  onSaved: (result: LogResult) => void;
}) {
  const db = useSQLiteContext();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  // A ref, not just state: a fast double tap must not insert two sessions.
  const inFlight = useRef(false);

  useEffect(() => {
    setText('');
  }, [book?.id]);

  const entry = book
    ? parsePageEntry(text, book.currentPage, book.totalPages)
    : ({ kind: 'empty' } as const);
  const canSave = !saving && (entry.kind === 'forward' || entry.kind === 'backwards');

  let hint = book?.totalPages
    ? `${plural(Math.max(0, book.totalPages - book.currentPage), 'page')} to go`
    : 'Type the page you reached';
  let hintStyle = styles.hint;
  if (entry.kind === 'invalid') {
    hint = entry.message;
    hintStyle = styles.hintError;
  } else if (entry.kind === 'same') {
    hint = 'Same page as last time';
  } else if (entry.kind === 'backwards') {
    hint = `Moves you back ${plural(-entry.delta, 'page')} (a correction)`;
    hintStyle = styles.hintWarn;
  } else if (entry.kind === 'forward') {
    hint = entry.finishes
      ? `+${plural(entry.delta, 'page')} · finishes the book`
      : `+${plural(entry.delta, 'page')}`;
    hintStyle = styles.hintGood;
  }

  function press(key: (typeof KEYS)[number]) {
    if (key === 'clear') return setText('');
    if (key === 'back') return setText((current) => current.slice(0, -1));
    setText((current) => {
      if (current.length >= MAX_DIGITS) return current;
      if (current === '' && key === '0') return current;
      return current + key;
    });
  }

  async function write(target: Book, page: number, delta: number) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const finished = await logProgress(db, target.id, target.currentPage, page);
      setText('');
      onSaved({ book: target, page, delta, finished });
    } catch {
      notify('Save failed', 'Your progress was not saved. Try again.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  function save() {
    if (!book || !canSave) return;
    if (entry.kind === 'forward') {
      void write(book, entry.page, entry.delta);
    } else if (entry.kind === 'backwards') {
      const target = book;
      const { page, delta } = entry;
      confirmDialog(
        'Go back to an earlier page?',
        `This corrects your place in ${target.title} from page ${target.currentPage} to page ${page}. Pages you already logged still count.`,
        'Correct page',
        () => void write(target, page, delta),
        false
      );
    }
  }

  return (
    <Modal visible={book !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose} accessible={false}>
        <Pressable
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
          onPress={() => {}}
          accessibilityViewIsModal
          accessibilityLabel={book ? `Log tonight's page for ${book.title}` : 'Log page'}
        >
          {book && (
            <>
              <View style={styles.handle} />
              <View style={styles.headerRow}>
                <BookCover uri={book.coverUrl} title={book.title} style={styles.miniCover} />
                <View style={styles.headerText}>
                  <Text style={styles.title} numberOfLines={1}>
                    {book.title}
                  </Text>
                  <Text style={styles.meta}>
                    {book.totalPages
                      ? `You were on page ${book.currentPage} of ${book.totalPages}`
                      : `You were on page ${book.currentPage}`}
                  </Text>
                </View>
                <Pressable
                  style={styles.close}
                  onPress={onClose}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Close without saving"
                >
                  <Text style={styles.closeText}>Cancel</Text>
                </Pressable>
              </View>

              <View
                style={styles.display}
                accessible
                accessibilityLiveRegion="polite"
                accessibilityLabel={text ? `Page ${text}. ${hint}` : hint}
              >
                <Text style={styles.displayLabel}>Page reached</Text>
                <Text style={[styles.displayValue, !text && styles.displayEmpty]}>
                  {text || '—'}
                </Text>
                <Text style={[styles.hintBase, hintStyle]}>{hint}</Text>
              </View>

              <View style={styles.pad}>
                {KEYS.map((key) => (
                  <Pressable
                    key={key}
                    style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
                    onPress={() => press(key)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      key === 'clear' ? 'Clear' : key === 'back' ? 'Delete digit' : key
                    }
                  >
                    <Text style={[styles.keyText, key === 'clear' && styles.keyTextSmall]}>
                      {key === 'clear' ? 'Clear' : key === 'back' ? '⌫' : key}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Pressable
                style={[styles.save, !canSave && styles.saveDisabled]}
                disabled={!canSave}
                onPress={save}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSave, busy: saving }}
                accessibilityLabel={saving ? 'Saving' : 'Save page'}
              >
                <Text style={[styles.saveText, !canSave && styles.saveTextDisabled]}>
                  {saving ? 'Saving…' : 'Save'}
                </Text>
              </Pressable>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    sheet: {
      width: '100%',
      maxWidth: 520,
      alignSelf: 'center',
      backgroundColor: colors.card,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderBottomWidth: 0,
      borderColor: colors.border,
      paddingHorizontal: 20,
      paddingTop: 10,
    },
    handle: {
      width: 36,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.border,
      alignSelf: 'center',
      marginBottom: 14,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    miniCover: { width: 40, height: 60, borderRadius: 3, backgroundColor: colors.border },
    headerText: { flex: 1, minWidth: 0 },
    title: { color: colors.text, fontSize: 17, fontWeight: '700' },
    meta: { color: colors.textDim, fontSize: 13, marginTop: 2 },
    close: { minHeight: 44, justifyContent: 'center', paddingLeft: 8 },
    closeText: { color: colors.textDim, fontSize: 14, fontWeight: '600' },
    display: { alignItems: 'center', marginTop: 12 },
    displayLabel: {
      color: colors.textDim,
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 1,
      textTransform: 'uppercase',
    },
    displayValue: {
      color: colors.text,
      fontSize: 52,
      fontWeight: '700',
      letterSpacing: -1,
      fontVariant: ['tabular-nums'],
    },
    displayEmpty: { color: colors.border },
    hintBase: { fontSize: 14, minHeight: 20, fontWeight: '600' },
    hint: { color: colors.textDim },
    hintGood: { color: colors.primary },
    hintWarn: { color: colors.tertiary },
    hintError: { color: colors.danger },
    pad: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
    key: {
      flexBasis: '31%',
      flexGrow: 1,
      height: 52,
      borderRadius: 12,
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    keyPressed: { backgroundColor: colors.border },
    keyText: { color: colors.text, fontSize: 24, fontWeight: '500' },
    keyTextSmall: { fontSize: 15, fontWeight: '600' },
    save: {
      marginTop: 12,
      height: 56,
      borderRadius: 16,
      backgroundColor: colors.text,
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveDisabled: { backgroundColor: colors.border },
    saveText: { color: colors.bg, fontSize: 17, fontWeight: '700' },
    saveTextDisabled: { color: colors.textDim },
  });
