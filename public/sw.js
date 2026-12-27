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
 *  - Push: shows episode alerts and daily summaries; tapping one opens the
 *    title (or the calendar), reusing an open window when there is one.
 */
const VERSION = 'v5'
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
          // Only a good page may become the offline shell, never an error page or a downloaded backup.
          if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
            const copy = res.clone()
            caches.open(SHELL).then((c) => c.put('/', copy))
          }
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
              // Never keep a page answered in place of a missing script.
              if (res.ok && !(res.headers.get('content-type') || '').includes('text/html')) {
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

self.addEventListener('push', (e) => {
  let data = {}
  try {
    data = e.data ? e.data.json() : {}
  } catch {
    data = { body: e.data ? e.data.text() : '' }
  }
  e.waitUntil(
    self.registration.showNotification(data.title || 'WatchVault', {
      body: data.body || '',
      tag: data.tag || undefined,
      icon: '/icons/icon-192.png',
      // Android draws only the badge's transparency, so it needs its own one-colour image.
      badge: '/icons/badge-96.png',
      data: { url: typeof data.url === 'string' && /^\/(?!\/)/.test(data.url) ? data.url : '/' },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins.find((w) => w.url.startsWith(self.location.origin))
      if (win) return win.focus().then(() => win.navigate(url)).catch(() => self.clients.openWindow(url))
      return self.clients.openWindow(url)
    }),
  )
})
