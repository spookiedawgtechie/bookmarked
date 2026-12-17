# iOS web performance + Tonight quick log — 2026-12-17

Branch `feature/ios-web-perf-tonight`. Nothing built on EAS, nothing deployed.

## How it was measured

- Production web export served locally with the real COOP/COEP/CSP headers (`serve.json`).
- Test library: 60 real Open Library books (3 reading, 37 finished this year, 20 want), 488 sessions, imported through the normal backup path.
- Headless Chrome (playwright-core, scratch only) with a persistent profile, so OPFS database + service worker survive between launches like a home-screen app. Each launch: HTTP cache cleared (Open Library covers expire after 3 h, so a nightly open never has them), **4x CPU slowdown**, 4G-like network (150 ms latency, ~9 Mbit/s). Median of 5 launches per build, two interleaved rounds.
- Marks come from `lib/perf.ts`. On any device, open `/perf` after a cold start to read the same timeline.
- Caveat: 4x-throttled desktop Chrome approximates an older iPhone. Safari's engine differs. Real iPhone numbers need a preview deploy and `/perf`.

## Results (before = a2f7440 instrumented, after = this branch)

| Milestone | Before | After |
|---|---|---|
| HTML served | 184 ms | 28 ms |
| JS bundle evaluated | 994 ms | 611 ms |
| First contentful paint | 1.24 s | 0.92 s |
| SQLite open (WASM + OPFS) | 136 ms | 146 ms (unchanged) |
| Migration check | 6 ms | 11 ms (no-op either way) |
| Shelf data ready | 2.01 s | 1.80 s |
| Visible covers loaded | 6.0 s | 2.25 s |
| Tab switch to Stats / open a book | 320 / 406 ms | 371 / 442 ms (not improved) |
| Evening launch to Tonight ready | — | 2.06 s |
| Direct `/tonight` ready | — | 1.53 s |

Bundle: entry 1.69 MB to 1.4 MB, plus a 207 KB recap-only chunk. A 956 KB icon font is gone from web.

## Causes, biggest first

1. **Covers (≈4 s of the wait).** A cover URL goes covers.openlibrary.org, then archive.org, then a server that extracts the JPEG from a zip on demand: 1.1–3.5 s each, and `Cache-Control: max-age=10800` (3 h). The service worker fetched covers network-first, so its cache only helped offline. expo-image also defaults to `loading="lazy"` on web, which delayed even on-screen covers. Fix: cover-ID URLs are immutable, so they are now cache-first in a deploy-surviving `bookmarked-covers-v1` cache, fetched in CORS mode so html2canvas (`useCORS`) can reuse them; capped at 800. `BookCover` is eager by default and the long list grid stays lazy.
2. **Main-thread JS (805 ms long task at 4x).** One 1.7 MB bundle parsed and run before anything renders. Fixes: the web tab icons were Material Symbols from a 956 KB font (plus its glyph table in JS), now inline SVG through `components/TabIcon.web.tsx`. html2canvas (196 KB) is a dynamic import preloaded on the recap screen. What remains is mostly react-dom + react-native-web + expo-router: framework cost.
3. **Network-first HTML.** Each launch waited on a round trip (and could hang on a bad connection). The shell is content-hashed and precached, so it is now cache-first. Updates arrive one launch later, which is standard for an app-shell PWA.
4. **Not the problem:** SQLite-WASM open (~140 ms) and migration (no-op). Screen changes are 0.3–0.45 s at 4x, mostly React Native Web rendering, and were not changed.

## Bugs found on the way

- **Production bug (pre-existing):** web recap poster sharing always failed. `lib/share.ts` used `fetch('data:…')`, which the CSP blocks (`connect-src` has no `data:`). Fixed with `atob`. Verified headless with production headers: the poster exports with covers.
- **Caught before shipping:** navigation lookup across all caches returned the previous version's `index.html`, so updates would never land. Now it reads only the current version's cache. Verified: the first launch after a new build runs old, the second runs new.
- `serve` redirects `/index.html` to `/` (Vercel does not). The worker re-wraps redirected cached shells.
- Back buttons announced "(tabs), back"; the tab group is now titled "Bookmarked".

## Tonight

- `/tonight` shows every book in progress with a numeric field. Return or Save calls `logProgress()` (single write path, one transaction). No schema change: `getCurrentlyReading`, `getPagesLoggedSince` (read-only), and app_settings key `evening_tonight` (device-local, not in backups).
- Evening launch (20:00–03:59): a launch, or a resume after 30+ minutes, that lands on the Shelf pushes Tonight when a book is in progress. Back returns to the Shelf. Stats → Personalise → Evening launch turns it off.
- Verified: 9 new tests (rules + real SQLite), manual browser run (typo rejection, save, today count, finishing, Done total), and headless timezone runs (21:00 opens Tonight, 12:00 stays on Shelf, setting off is respected).

## iPhone: nightly reminder with Shortcuts

Limitation: Shortcuts cannot open a Home Screen web app, and "Open URLs" opens Safari, which has its **own separate storage** (an empty library). So the reminder is a notification. Tapping the Bookmarked icon at night lands on Tonight by itself. Not yet verified on a device.

1. Shortcuts → Automation → **+** → **Time of Day** → 10:30 PM, Repeat **Daily** → **Run Immediately** (turn off Notify When Run) → Next.
2. **New Blank Automation** → Add Action → **Show Notification**. Title "Bookmarked"; body "What page did you reach tonight?" → Done.
3. At 10:30 pm, tap the Bookmarked Home Screen icon (not the notification, which opens Shortcuts). It opens straight to Tonight.

Optional: Action Button or Back Tap (Settings → Accessibility → Touch → Back Tap) can't launch the web app either. Keep the icon in the dock.

## Not done / deferred

- Real-iPhone numbers: needs a Vercel preview deploy (owner's call), then `/perf` after a cold start.
- Screen-change speed, the Shelf's three full-table queries (~0.6 s at 4x), and expo-router async routes: next candidates, measured but not changed.
- Owner-deferred: reading plans/checkpoints, "N days without reading" nags, native iOS app.
