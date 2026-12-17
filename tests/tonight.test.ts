import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addBook,
  getAllBooks,
  getAllSessions,
  getCurrentlyReading,
  getPagesLoggedSince,
  logProgress,
  migrate,
  setStatus,
} from '../lib/db';
import {
  eveningTonightEnabled,
  isEveningHour,
  parsePageEntry,
  startOfLocalDayIso,
} from '../lib/tonight';
import { pagesPerRecentDay } from '../lib/stats';
import { NodeSQLiteAdapter } from './sqlite';

test('page entry accepts forward progress and flags the finishing page', () => {
  assert.deepEqual(parsePageEntry('120', 100, 300), {
    kind: 'forward',
    page: 120,
    delta: 20,
    finishes: false,
  });
  assert.deepEqual(parsePageEntry(' 300 ', 100, 300), {
    kind: 'forward',
    page: 300,
    delta: 200,
    finishes: true,
  });
  // Unknown page count: progress is fine, it just can never auto-finish.
  assert.deepEqual(parsePageEntry('999', 10, null), {
    kind: 'forward',
    page: 999,
    delta: 989,
    finishes: false,
  });
});

test('page entry rejects typos instead of clamping them', () => {
  assert.equal(parsePageEntry('', 10, 300).kind, 'empty');
  assert.equal(parsePageEntry('12a', 10, 300).kind, 'invalid');
  assert.equal(parsePageEntry('-5', 10, 300).kind, 'invalid');
  assert.equal(parsePageEntry('12.5', 10, 300).kind, 'invalid');
  assert.deepEqual(parsePageEntry('301', 10, 300), {
    kind: 'invalid',
    message: 'This edition has 300 pages',
  });
});

test('page entry distinguishes unchanged pages and corrections', () => {
  assert.deepEqual(parsePageEntry('50', 50, 300), { kind: 'same', page: 50 });
  assert.deepEqual(parsePageEntry('40', 50, 300), { kind: 'backwards', page: 40, delta: -10 });
});

test('evening window runs from 20:00 to 03:59 local time', () => {
  const at = (hour: number, minute = 0) => new Date(2027, 0, 1, hour, minute);
  assert.equal(isEveningHour(at(19, 59)), false);
  assert.equal(isEveningHour(at(20, 0)), true);
  assert.equal(isEveningHour(at(22, 30)), true);
  assert.equal(isEveningHour(at(3, 59)), true);
  assert.equal(isEveningHour(at(4, 0)), false);
  assert.equal(isEveningHour(at(12, 0)), false);
});

test('evening launch defaults on and only an explicit off disables it', () => {
  assert.equal(eveningTonightEnabled(null), true);
  assert.equal(eveningTonightEnabled('on'), true);
  assert.equal(eveningTonightEnabled('off'), false);
});

test('start of local day is local midnight', () => {
  const iso = startOfLocalDayIso(new Date(2027, 0, 1, 22, 30, 15));
  const midnight = new Date(iso);
  assert.equal(midnight.getFullYear(), 2027);
  assert.equal(midnight.getMonth(), 0);
  assert.equal(midnight.getDate(), 1);
  assert.equal(midnight.getHours(), 0);
  assert.equal(midnight.getMinutes(), 0);
});

async function libraryWithBooks(): Promise<NodeSQLiteAdapter> {
  const adapter = new NodeSQLiteAdapter();
  const db = adapter.asDatabase();
  await migrate(db);
  for (const [key, title] of [
    ['/works/OL1W', 'Reading A'],
    ['/works/OL2W', 'Reading B'],
    ['/works/OL3W', 'Wishlist C'],
  ]) {
    await addBook(db, {
      olKey: key,
      title,
      author: 'Author',
      coverUrl: null,
      totalPages: 200,
      editionKey: null,
      isbn: null,
      publisher: null,
      publishDate: null,
      language: null,
    });
  }
  const books = await getAllBooks(db);
  for (const book of books.filter((b) => b.title.startsWith('Reading'))) {
    await setStatus(db, book.id, 'reading');
  }
  return adapter;
}

test('Tonight lists only books in progress, most recently active first', async () => {
  const adapter = await libraryWithBooks();
  const db = adapter.asDatabase();
  const reading = await getCurrentlyReading(db);
  assert.deepEqual(reading.map((b) => b.title).sort(), ['Reading A', 'Reading B']);

  const b = reading.find((book) => book.title === 'Reading B')!;
  // Make B clearly the most recent activity regardless of same-ms timestamps.
  adapter.raw
    .prepare("UPDATE reading_entries SET updated_at = '2999-01-01T00:00:00.000Z' WHERE id = ?")
    .run(b.readingId);
  assert.equal((await getCurrentlyReading(db))[0].title, 'Reading B');
});

test('a Tonight save writes a normal session and counts toward today', async () => {
  const adapter = await libraryWithBooks();
  const db = adapter.asDatabase();
  const [book] = await getCurrentlyReading(db);
  const midnight = startOfLocalDayIso(new Date());

  assert.equal(await logProgress(db, book.id, 0, 35), false);
  assert.equal(await logProgress(db, book.id, 35, 60), false);

  const sessions = (await getAllSessions(db)).filter((s) => s.bookId === book.id);
  assert.equal(sessions.length, 2);
  assert.equal((await getPagesLoggedSince(db, midnight)).get(book.id), 60);

  // A backwards correction is recorded but never counts as negative pages.
  await logProgress(db, book.id, 60, 50);
  assert.equal((await getPagesLoggedSince(db, midnight)).get(book.id), 60);
  // Sessions from before the cut-off are excluded.
  assert.equal((await getPagesLoggedSince(db, '2999-01-01T00:00:00.000Z')).size, 0);
});

test('reaching the last page from Tonight finishes the book and drops it from the list', async () => {
  const adapter = await libraryWithBooks();
  const db = adapter.asDatabase();
  const [book] = await getCurrentlyReading(db);
  assert.equal(await logProgress(db, book.id, 0, 200), true);

  const remaining = await getCurrentlyReading(db);
  assert.equal(remaining.length, 1);
  assert.notEqual(remaining[0].id, book.id);
  const finished = (await getAllBooks(db)).find((b) => b.id === book.id)!;
  assert.equal(finished.status, 'read');
  assert.equal(finished.currentPage, 200);
});

test('setting a book aside leaves Tonight but keeps its page and history', async () => {
  const adapter = await libraryWithBooks();
  const db = adapter.asDatabase();
  const [book] = await getCurrentlyReading(db);
  await logProgress(db, book.id, 0, 88);

  await setStatus(db, book.id, 'want');
  assert.ok(!(await getCurrentlyReading(db)).some((b) => b.id === book.id));
  const aside = (await getAllBooks(db)).find((b) => b.id === book.id)!;
  assert.equal(aside.status, 'want');
  assert.equal(aside.currentPage, 88);
  assert.equal((await getAllSessions(db)).filter((s) => s.bookId === book.id).length, 1);

  // Picking it back up resumes from the same page.
  await setStatus(db, book.id, 'reading');
  const resumed = (await getCurrentlyReading(db)).find((b) => b.id === book.id)!;
  assert.equal(resumed.currentPage, 88);
});

test('pages per recent day covers the last seven days, oldest first', () => {
  const now = new Date(2027, 0, 7, 22, 30);
  const at = (day: number, hour = 22) => new Date(2027, 0, day, hour).toISOString();
  const session = (day: number, from: number, to: number) => ({
    id: day * 100 + from,
    bookId: 1,
    readingId: 1,
    fromPage: from,
    toPage: to,
    loggedAt: at(day),
  });
  const days = pagesPerRecentDay(
    [session(7, 10, 30), session(7, 30, 25), session(5, 0, 12), session(1, 0, 99)] as never,
    7,
    now
  );
  assert.equal(days.length, 7);
  assert.equal(days[0].key, '2027-01-01');
  assert.deepEqual(days.map((d) => d.pages), [99, 0, 0, 0, 12, 0, 20]);
});
