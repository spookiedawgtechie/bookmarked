// Runs after `expo export --platform web`: copies public/ assets into dist
// and injects PWA + Open Graph tags that Expo's single-output HTML lacks.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const pub = path.join(root, 'public');

for (const f of fs.readdirSync(pub)) {
  fs.copyFileSync(path.join(pub, f), path.join(dist, f));
}

const SITE = 'https://bookmarked-psi.vercel.app';
const tags = [
  '<link rel="manifest" href="/manifest.json"/>',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png"/>',
  '<meta name="theme-color" content="#000000"/>',
  '<meta name="mobile-web-app-capable" content="yes"/>',
  '<meta name="apple-mobile-web-app-capable" content="yes"/>',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"/>',
  '<meta name="apple-mobile-web-app-title" content="Bookmarked"/>',
  '<meta name="description" content="A personal Letterboxd for books - track reading, ratings and yearly recaps."/>',
  '<meta property="og:title" content="Bookmarked"/>',
  '<meta property="og:description" content="A personal Letterboxd for books - track reading, ratings and yearly recaps."/>',
  `<meta property="og:image" content="${SITE}/og-image.png"/>`,
  `<meta property="og:url" content="${SITE}"/>`,
  '<meta property="og:type" content="website"/>',
  '<meta name="twitter:card" content="summary_large_image"/>',
  '<script src="/register-sw.js" defer></script>',
].join('');

const indexPath = path.join(dist, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace('</head>', tags + '</head>');
fs.writeFileSync(indexPath, html);

// Register a generated service worker from a same-origin external script so
// the production CSP can keep blocking inline JavaScript.
const registration = `if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  });
}\n`;
fs.writeFileSync(path.join(dist, 'register-sw.js'), registration);

function walkFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walkFiles(full) : [full];
  });
}

const precache = walkFiles(dist)
  .filter((file) => path.basename(file) !== 'sw.js')
  .map((file) => '/' + path.relative(dist, file).replace(/\\/g, '/'));
const cacheVersion = crypto
  .createHash('sha256')
  .update(html + JSON.stringify(precache))
  .digest('hex')
  .slice(0, 12);

// Service worker strategy (measured 2026-12, see .claude/audits perf report):
// - App shell: cache-first. Every file name is content-hashed and the shell is
//   precached on install, so the network adds latency without adding freshness.
//   A new deploy installs a new worker (byte-different sw.js) which takes over
//   and serves the new shell on the next launch.
// - Open Library cover images: cache-first in a separate cache that survives
//   deploys. A cover URL names an immutable image ID, while the network path is
//   two redirects plus archive.org unpacking a zip (1-3.5 s per cover, HTTP
//   cache only 3 h). Covers are fetched in CORS mode so the cached copy can
//   also satisfy html2canvas's CORS requests when rendering recap posters.
// - Other Open Library API calls: network-first with offline fallback.
const serviceWorker = `const CACHE = 'bookmarked-${cacheVersion}';
const COVER_CACHE = 'bookmarked-covers-v1';
const MAX_COVERS = 800;
const PRECACHE = ${JSON.stringify(precache)};

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  // Keep the previous shell cache as well: a page that launched on the old
  // version may still request its own hashed files after this worker takes over.
  event.waitUntil(
    caches.keys()
      .then((keys) => {
        const shells = keys.filter((key) => key.startsWith('bookmarked-') && key !== COVER_CACHE && key !== CACHE);
        return Promise.all(shells.slice(0, -1).map((key) => caches.delete(key)));
      })
      .then(() => self.clients.claim())
  );
});

function isCoverImage(url) {
  return url.hostname === 'covers.openlibrary.org' && url.pathname.startsWith('/b/');
}

async function trimCovers(cache) {
  const keys = await cache.keys();
  // Cache keys come back in insertion order: drop the oldest beyond the cap.
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_COVERS)).map((key) => cache.delete(key)));
}

async function coverResponse(request) {
  const cache = await caches.open(COVER_CACHE);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  try {
    const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
    if (response.ok) {
      await cache.put(request.url, response.clone());
      trimCovers(cache).catch(() => {});
    }
    return response;
  } catch (error) {
    // CORS-mode failure on an unusual redirect: fall back to the page's own request.
    return fetch(request);
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith(
      // Look only in this version's cache: the previous version's cache is
      // kept for in-flight pages and also holds an (old) /index.html.
      caches.open(CACHE).then((cache) => cache.match('/index.html')).then(async (cached) => {
        // Browsers reject a redirected response for a navigation (some static
        // servers redirect /index.html to /). Re-wrap it; the stored headers,
        // including COOP/COEP for SQLite's SharedArrayBuffer, are kept.
        if (cached && cached.redirected) {
          return new Response(await cached.blob(), { status: 200, headers: cached.headers });
        }
        return cached ||
          fetch(request).then((response) => {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
            return response;
          });
      })
    );
    return;
  }

  if (isCoverImage(url)) {
    event.respondWith(coverResponse(request));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request))
    );
    return;
  }

  if (
    url.hostname === 'openlibrary.org' ||
    url.hostname === 'covers.openlibrary.org' ||
    url.hostname === 'archive.org' ||
    url.hostname.endsWith('.archive.org')
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok || response.type === 'opaque') {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
  }
});
`;
fs.writeFileSync(path.join(dist, 'sw.js'), serviceWorker);

console.log('postbuild-web: copied assets, injected metadata, and generated offline shell');
