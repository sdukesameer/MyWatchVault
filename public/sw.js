/**
 * WatchVault service worker.
 *  - Navigations: network-first, cached shell as the offline fallback, so a new
 *    deploy is picked up on the very next load.
 *  - /assets/* (hashed): cache-first; the name changes whenever the content does.
 *  - Everything else, including /api/* and poster images from other hosts, is
 *    left to the browser. A fetch() made here is held to the CSP's
 *    connect-src 'self', so re-fetching TMDB or AniList artwork from the worker
 *    would be refused; <img> loads them directly under img-src instead, and the
 *    browser's HTTP cache keeps them.
 *  - Every respondWith() resolves to a Response, never undefined.
 */
const VERSION = 'v3'
const SHELL = `wv-shell-${VERSION}`
const ASSETS = `wv-assets-${VERSION}`

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/icon.svg', '/manifest.webmanifest']).catch(() => {})).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.endsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(SHELL).then((c) => c.put('/', copy))
          return res
        })
        .catch(async () => (await caches.match('/')) || Response.error()),
    )
    return
  }

  if (url.origin === location.origin && url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req)
            .then((res) => {
              if (res.ok) {
                const copy = res.clone()
                caches.open(ASSETS).then((c) => c.put(req, copy))
              }
              return res
            })
            .catch(() => Response.error()),
      ),
    )
    return
  }
})
