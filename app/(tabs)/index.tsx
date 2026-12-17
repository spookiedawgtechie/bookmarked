import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookCover } from '../../components/BookCover';
import { Fade } from '../../components/Fade';
import { LogSheet, type LogResult } from '../../components/LogSheet';
import { TabIcon } from '../../components/TabIcon';
import { notify } from '../../lib/alert';
import {
  getAllReadingHistory,
  getAllSessions,
  getCurrentlyReading,
  getPagesLoggedSince,
  setStatus,
} from '../../lib/db';
import { plural } from '../../lib/format';
import { coverRequestUrl } from '../../lib/openlibrary';
import { perfMark } from '../../lib/perf';
import { currentStreakDays, pagesInLastDays, pagesInYear, pagesPerRecentDay } from '../../lib/stats';
import { startOfLocalDayIso } from '../../lib/tonight';
import { useTheme, useThemedStyles, type ThemeColors } from '../../lib/theme';
import type { Book, ReadingSession } from '../../lib/types';

const CONTENT_MAX = 520;
const SIDE_GAP = 22;
const BACKDROP_HEIGHT = 560;

type Toast = { text: string; bookId?: number } | null;

function percent(book: Book): number | null {
  if (!book.totalPages || book.totalPages <= 0) return null;
  return Math.min(100, Math.round((book.currentPage / book.totalPages) * 100));
}

// Tonight: the home screen. The books in progress sit in a cover carousel;
// tap the middle cover (or Log) to record the page you reached.
export default function TonightHome() {
  const db = useSQLiteContext();
  const { colors, resolvedMode } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, CONTENT_MAX);

  const [reading, setReading] = useState<Book[] | null>(null);
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  const [finishedThisYear, setFinishedThisYear] = useState(0);
  const [today, setToday] = useState<Map<number, number>>(new Map());
  const [index, setIndex] = useState(0);
  const [logBook, setLogBook] = useState<Book | null>(null);
  const [menuBook, setMenuBook] = useState<Book | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const year = new Date().getFullYear();

  const refresh = useCallback(() => {
    perfMark('shelf:query-start');
    Promise.all([
      getCurrentlyReading(db),
      getAllSessions(db),
      getAllReadingHistory(db),
      getPagesLoggedSince(db, startOfLocalDayIso(new Date())),
    ])
      .then(([nextReading, nextSessions, history, nextToday]) => {
        setReading(nextReading);
        setSessions(nextSessions);
        setFinishedThisYear(
          history.filter(
            (b) => b.status === 'read' && b.finishedAt && new Date(b.finishedAt).getFullYear() === year
          ).length
        );
        setToday(nextToday);
        perfMark('shelf:data-ready');
        perfMark('tonight:data-ready');
      })
      .catch(() => setReading([]));
  }, [db, year]);

  useFocusEffect(refresh);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    []
  );

  const books = reading ?? [];
  const current = books.length > 0 ? books[Math.min(index, books.length - 1)] : null;
  const currentIndex = current ? books.indexOf(current) : 0;

  const go = useCallback(
    (step: number) => {
      setIndex((i) => Math.max(0, Math.min(books.length - 1, Math.min(i, books.length - 1) + step)));
    },
    [books.length]
  );

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderRelease: (_, g) => {
          if (g.dx < -40) go(1);
          else if (g.dx > 40) go(-1);
        },
      }),
    [go]
  );

  function showToast(next: Toast) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(next);
    toastTimer.current = setTimeout(() => setToast(null), next?.bookId ? 5000 : 2800);
  }

  function onSaved(result: LogResult) {
    setLogBook(null);
    if (result.finished) {
      showToast({ text: `Finished ${result.book.title} · rate it ›`, bookId: result.book.id });
    } else if (result.delta > 0) {
      showToast({ text: `Saved · +${plural(result.delta, 'page')} tonight` });
    } else {
      showToast({ text: `Corrected to page ${result.page}` });
    }
    refresh();
  }

  async function setAside(book: Book) {
    setMenuBook(null);
    try {
      // 'want' keeps current_page, so the place is kept for when you return.
      await setStatus(db, book.id, 'want');
      showToast({ text: `${book.title} set aside at page ${book.currentPage}` });
      refresh();
    } catch {
      notify('Could not set aside', 'Nothing changed. Try again.');
    }
  }

  // Carousel geometry: a centred cover with the neighbours peeking in.
  const coverW = Math.min(176, Math.floor(width * 0.45));
  const coverH = Math.round(coverW * 1.5);
  const sideW = Math.round(coverW * 0.74);
  const sideH = Math.round(sideW * 1.5);
  const centerLeft = Math.round((width - coverW) / 2);

  const weekPages = pagesInLastDays(sessions, 7);
  const streak = currentStreakDays(sessions);
  const days = pagesPerRecentDay(sessions, 7);
  const maxDay = Math.max(1, ...days.map((d) => d.pages));
  const pagesThisYear = pagesInYear(sessions, year);
  const pct = current ? percent(current) : null;
  const todayForCurrent = current ? today.get(current.id) ?? 0 : 0;
  const dateLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  return (
    <View style={styles.screen}>
      {current?.coverUrl ? (
        <View style={styles.backdrop} pointerEvents="none">
          <Image
            source={{ uri: coverRequestUrl(current.coverUrl) }}
            style={[StyleSheet.absoluteFill, { opacity: resolvedMode === 'light' ? 0.35 : 0.55 }]}
            contentFit="cover"
            blurRadius={40}
            cachePolicy="memory-disk"
            transition={300}
          />
          <Fade color={colors.bg} height={BACKDROP_HEIGHT} />
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.date}>{dateLabel}</Text>
            <Text style={styles.h1} accessibilityRole="header">
              Tonight
            </Text>
          </View>
          <Pressable
            style={styles.iconBtn}
            onPress={() => router.push('/library')}
            accessibilityRole="button"
            accessibilityLabel="Search your library"
          >
            <TabIcon name="search" color={colors.text} />
          </Pressable>
        </View>

        {reading === null ? (
          <View style={{ height: coverH + 140 }} />
        ) : current === null ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Nothing in progress</Text>
            <Text style={styles.emptyText}>
              Start a book from your Library and it will sit here, ready for tonight&apos;s page.
            </Text>
            <Pressable
              style={styles.primaryBtn}
              onPress={() => router.push('/library')}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>Open Library</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={[styles.carousel, { height: coverH }]} {...pan.panHandlers}>
              {books.map((book, i) => {
                const offset = i - currentIndex;
                if (Math.abs(offset) > 1) return null;
                const center = offset === 0;
                const w = center ? coverW : sideW;
                const h = center ? coverH : sideH;
                const left = center
                  ? centerLeft
                  : offset < 0
                    ? centerLeft - SIDE_GAP - sideW
                    : centerLeft + coverW + SIDE_GAP;
                return (
                  <Pressable
                    key={book.id}
                    onPress={() => (center ? setLogBook(book) : setIndex(i))}
                    onLongPress={() =>
                      router.push({ pathname: '/book/[id]', params: { id: String(book.id) } })
                    }
                    style={[
                      styles.slot,
                      { left, top: (coverH - h) / 2, width: w, height: h, opacity: center ? 1 : 0.5 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={center ? `Log tonight's page for ${book.title}` : `Show ${book.title}`}
                    accessibilityHint={center ? 'Long press for book details' : undefined}
                  >
                    <BookCover
                      uri={book.coverUrl}
                      title={book.title}
                      style={styles.cover}
                      showTitleFallback
                      fallbackTextStyle={styles.coverFallback}
                    />
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.info}>
              <View style={styles.titleRow}>
                <View style={styles.menuSpacer} />
                <Text style={styles.title} numberOfLines={2}>
                  {current.title}
                </Text>
                <Pressable
                  style={styles.menuBtn}
                  onPress={() => setMenuBook(current)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`More options for ${current.title}`}
                >
                  <Text style={styles.menuDots}>•••</Text>
                </Pressable>
              </View>
              {current.author ? (
                <Text style={styles.author} numberOfLines={1}>
                  {current.author}
                </Text>
              ) : null}
              {pct !== null ? (
                <>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${pct}%` }]} />
                  </View>
                  <Text style={styles.progress}>
                    Page {current.currentPage} of {current.totalPages} · {pct}%
                    {todayForCurrent > 0 ? ` · +${todayForCurrent} today` : ''}
                  </Text>
                </>
              ) : (
                <Text style={styles.progress}>Page {current.currentPage}</Text>
              )}
            </View>

            {books.length > 1 && (
              <View style={styles.dots}>
                {books.map((book, i) => (
                  <Pressable
                    key={book.id}
                    style={styles.dotHit}
                    onPress={() => setIndex(i)}
                    accessibilityRole="button"
                    accessibilityLabel={`Book ${i + 1} of ${books.length}: ${book.title}`}
                    accessibilityState={{ selected: i === currentIndex }}
                  >
                    <View style={[styles.dot, i === currentIndex && styles.dotActive]} />
                  </Pressable>
                ))}
              </View>
            )}

            <Pressable
              style={styles.primaryBtn}
              onPress={() => setLogBook(current)}
              accessibilityRole="button"
              accessibilityLabel={`Log tonight's page for ${current.title}`}
            >
              <Text style={styles.primaryBtnText}>Log tonight&apos;s page</Text>
            </Pressable>
          </>
        )}

        {sessions.length > 0 && (
          <View style={styles.weekCard}>
            <View>
              <Text style={styles.weekTitle}>
                {streak > 0 ? `${plural(streak, 'night')} in a row` : 'Start a streak tonight'}
              </Text>
              <Text style={styles.weekSub}>{weekPages} pages this week</Text>
            </View>
            <View
              style={styles.bars}
              accessible
              accessibilityLabel={`Last 7 days: ${days.map((d) => d.pages).join(', ')} pages`}
            >
              {days.map((d, i) => (
                <View key={d.key} style={styles.barCol}>
                  <View
                    style={[
                      styles.bar,
                      { height: Math.max(3, Math.round((d.pages / maxDay) * 26)) },
                      i === days.length - 1 ? styles.barToday : d.pages === 0 && styles.barEmpty,
                    ]}
                  />
                  <Text style={styles.barLabel}>
                    {d.date.toLocaleDateString(undefined, { weekday: 'narrow' })}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {(finishedThisYear > 0 || pagesThisYear > 0) && (
          <Pressable
            style={styles.yearRow}
            onPress={() => router.push(`/recap/${year}`)}
            accessibilityRole="button"
            accessibilityLabel={`Open ${year} recap: ${plural(finishedThisYear, 'book')}, ${pagesThisYear} pages`}
          >
            <Text style={styles.yearText}>
              {year} · {plural(finishedThisYear, 'book')} · {pagesThisYear.toLocaleString()} pages
            </Text>
            <Text style={styles.yearLink}>Recap ›</Text>
          </Pressable>
        )}
      </ScrollView>

      {toast && (
        <Pressable
          style={[styles.toast, { top: insets.top + 12 }]}
          onPress={() => {
            setToast(null);
            if (toast.bookId !== undefined) {
              router.push({ pathname: '/book/[id]', params: { id: String(toast.bookId) } });
            }
          }}
          accessibilityRole={toast.bookId !== undefined ? 'button' : 'text'}
          accessibilityLiveRegion="polite"
        >
          <Text style={styles.toastText} numberOfLines={1}>
            {toast.text}
          </Text>
        </Pressable>
      )}

      <LogSheet book={logBook} onClose={() => setLogBook(null)} onSaved={onSaved} />

      <Modal
        visible={menuBook !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuBook(null)}
      >
        <Pressable style={styles.menuOverlay} onPress={() => setMenuBook(null)} accessible={false}>
          <Pressable style={[styles.menuSheet, { marginBottom: insets.bottom + 16 }]} onPress={() => {}}>
            {menuBook && (
              <>
                <Text style={styles.menuTitle} numberOfLines={1}>
                  {menuBook.title}
                </Text>
                <Pressable
                  style={styles.menuItem}
                  onPress={() => {
                    const id = menuBook.id;
                    setMenuBook(null);
                    router.push({ pathname: '/book/[id]', params: { id: String(id) } });
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.menuItemText}>Book details</Text>
                </Pressable>
                <Pressable
                  style={styles.menuItem}
                  onPress={() => void setAside(menuBook)}
                  accessibilityRole="button"
                  accessibilityHint="Moves it to Up next in your Library and keeps your page"
                >
                  <Text style={styles.menuItemText}>Set aside (on hold or dropped)</Text>
                  <Text style={styles.menuItemSub}>
                    Leaves Tonight and moves to Up next. Your place, page {menuBook.currentPage}, is kept.
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.menuItem, styles.menuCancel]}
                  onPress={() => setMenuBook(null)}
                  accessibilityRole="button"
                >
                  <Text style={styles.menuCancelText}>Cancel</Text>
                </Pressable>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    backdrop: { position: 'absolute', top: 0, left: 0, right: 0, height: BACKDROP_HEIGHT, overflow: 'hidden' },
    content: { width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', paddingBottom: 40 },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
    },
    headerText: { flex: 1 },
    date: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
    h1: { color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.5, marginTop: 2 },
    iconBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primaryContainer,
    },
    carousel: { marginTop: 18, overflow: 'hidden' },
    slot: {
      position: 'absolute',
      borderRadius: 6,
      overflow: 'hidden',
      backgroundColor: colors.card,
      shadowColor: '#000',
      shadowOpacity: 0.5,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 12 },
      elevation: 10,
    },
    cover: { width: '100%', height: '100%' },
    coverFallback: { color: colors.textDim, fontSize: 14, fontWeight: '700', textAlign: 'center' },
    info: { alignItems: 'center', paddingHorizontal: 20, marginTop: 14 },
    titleRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
    menuSpacer: { width: 44 },
    title: {
      flex: 1,
      color: colors.text,
      fontSize: 22,
      fontWeight: '700',
      textAlign: 'center',
      lineHeight: 28,
    },
    menuBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    menuDots: { color: colors.textDim, fontSize: 14, fontWeight: '800', letterSpacing: 1 },
    author: { color: colors.textDim, fontSize: 14 },
    track: {
      width: 180,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginTop: 12,
      overflow: 'hidden',
    },
    fill: { height: 4, backgroundColor: colors.text },
    progress: { color: colors.textDim, fontSize: 13, marginTop: 6, fontWeight: '600' },
    dots: { flexDirection: 'row', justifyContent: 'center', marginTop: 4 },
    dotHit: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.border },
    dotActive: { width: 18, backgroundColor: colors.text },
    primaryBtn: {
      marginHorizontal: 20,
      marginTop: 12,
      height: 56,
      borderRadius: 16,
      backgroundColor: colors.text,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'stretch',
    },
    primaryBtnText: { color: colors.bg, fontSize: 17, fontWeight: '700' },
    weekCard: {
      marginHorizontal: 20,
      marginTop: 14,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderRadius: 16,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    weekTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
    weekSub: { color: colors.textDim, fontSize: 13, marginTop: 2 },
    bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
    barCol: { alignItems: 'center', gap: 4 },
    bar: { width: 8, borderRadius: 3, backgroundColor: colors.textDim },
    barToday: { backgroundColor: colors.text },
    barEmpty: { backgroundColor: colors.border },
    barLabel: { color: colors.textDim, fontSize: 10 },
    yearRow: {
      marginHorizontal: 20,
      marginTop: 10,
      minHeight: 46,
      paddingHorizontal: 16,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    yearText: { color: colors.textDim, fontSize: 14, fontWeight: '600', flexShrink: 1 },
    yearLink: { color: colors.text, fontSize: 14, fontWeight: '700' },
    empty: { alignItems: 'center', paddingHorizontal: 32, paddingVertical: 60 },
    emptyTitle: { color: colors.text, fontSize: 20, fontWeight: '700' },
    emptyText: {
      color: colors.textDim,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
      marginTop: 8,
      marginBottom: 8,
    },
    toast: {
      position: 'absolute',
      alignSelf: 'center',
      maxWidth: '90%',
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderRadius: 22,
      backgroundColor: colors.text,
    },
    toastText: { color: colors.bg, fontSize: 14, fontWeight: '700' },
    menuOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', padding: 12 },
    menuSheet: {
      width: '100%',
      maxWidth: 520,
      alignSelf: 'center',
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 8,
    },
    menuTitle: {
      color: colors.textDim,
      fontSize: 13,
      fontWeight: '700',
      textAlign: 'center',
      paddingVertical: 10,
      paddingHorizontal: 12,
    },
    menuItem: {
      minHeight: 52,
      justifyContent: 'center',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    menuItemText: { color: colors.text, fontSize: 16, fontWeight: '600' },
    menuItemSub: { color: colors.textDim, fontSize: 13, marginTop: 3, lineHeight: 18 },
    menuCancel: { alignItems: 'center' },
    menuCancelText: { color: colors.textDim, fontSize: 16, fontWeight: '700' },
  });
