// Pure rules for the Tonight quick-log screen (no React, no SQL) so they can
// be unit-tested. Writes still go through logProgress() in lib/db.ts.

/** app_settings key: open Tonight automatically on an evening launch. Device-local. */
export const EVENING_TONIGHT_KEY = 'evening_tonight';

/** Evening window, local time: 20:00 until 03:59 (late-night logging counts too). */
export const EVENING_START_HOUR = 20;
export const EVENING_END_HOUR = 4;

export function isEveningHour(date: Date): boolean {
  const hour = date.getHours();
  return hour >= EVENING_START_HOUR || hour < EVENING_END_HOUR;
}

/** The setting defaults to on; only an explicit 'off' disables it. */
export function eveningTonightEnabled(stored: string | null): boolean {
  return stored !== 'off';
}

/** ISO timestamp of the most recent local midnight, for "logged today". */
export function startOfLocalDayIso(date: Date): string {
  const midnight = new Date(date);
  midnight.setHours(0, 0, 0, 0);
  return midnight.toISOString();
}

export type PageEntry =
  | { kind: 'empty' }
  | { kind: 'invalid'; message: string }
  | { kind: 'same'; page: number }
  | { kind: 'backwards'; page: number; delta: number }
  | { kind: 'forward'; page: number; delta: number; finishes: boolean };

/**
 * Interprets what was typed as "the page I reached". Only whole numbers are
 * accepted; anything beyond the book's page count is rejected rather than
 * silently clamped, because it is almost always a typo.
 */
export function parsePageEntry(
  text: string,
  currentPage: number,
  totalPages: number | null
): PageEntry {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'empty' };
  if (!/^\d+$/.test(trimmed)) return { kind: 'invalid', message: 'Enter a page number' };
  const page = Number(trimmed);
  if (totalPages !== null && totalPages > 0 && page > totalPages) {
    return { kind: 'invalid', message: `This edition has ${totalPages} pages` };
  }
  if (page === currentPage) return { kind: 'same', page };
  if (page < currentPage) return { kind: 'backwards', page, delta: page - currentPage };
  return {
    kind: 'forward',
    page,
    delta: page - currentPage,
    finishes: totalPages !== null && totalPages > 0 && page >= totalPages,
  };
}
