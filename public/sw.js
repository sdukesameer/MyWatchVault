/**
 * WatchVault service worker.
 *  - Navigations: network-first, cached shell as the offline fallback, so a new
 *    deploy is picked up on the very next load.
 *  - /assets/* (hashed): cache-first; the name changes whenever the content does.
 *  - Poster/backdrop images: stale-while-revalidate in their own capped cache,
 *    so artwork you've seen shows instantly and offline.
 *  - /api/*: never cached here (the app keeps its own copy of the vault).
 */
const VERSION = 'v2'
const SHELL = `wv-shell-${VERSION}`
const ASSETS = `wv-assets-${VERSION}`
const IMAGES = `wv-images-${VERSION}`
const IMAGE_LIMIT = 600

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

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i])
}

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
        .catch(() => caches.match('/')),
    )
    return
  }

  if (url.origin === location.origin && url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              caches.open(ASSETS).then((c) => c.put(req, copy))
            }
            return res
          }),
      ),
    )
    return
  }

  if (req.destination === 'image' && url.origin !== location.origin) {
    e.respondWith(
      caches.open(IMAGES).then(async (cache) => {
        const hit = await cache.match(req)
        const network = fetch(req)
          .then((res) => {
            // Opaque cross-origin responses are cached too; the <img> can use them.
            if (res.ok || res.type === 'opaque') {
              cache.put(req, res.clone())
              trim(IMAGES, IMAGE_LIMIT)
            }
            return res
          })
          .catch(() => hit)
        return hit || network
      }),
    )
  }
})
