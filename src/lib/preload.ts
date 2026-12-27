let idle = false

/**
 * The app was updated while open, so a screen's file is gone: load the new version. Once a minute at
 * most, so a real outage shows the error screen instead of reloading for ever.
 */
export function reloadWhenAScreenIsGone() {
  window.addEventListener('vite:preloadError', (e) => {
    const KEY = 'wv2_reloaded'
    // Only for a screen someone opened. A failed background download must not wipe what they are typing.
    if (idle || !navigator.onLine || Date.now() - Number(sessionStorage.getItem(KEY)) < 60_000) return
    e.preventDefault()
    sessionStorage.setItem(KEY, String(Date.now()))
    window.location.reload()
  })
}

/** Fetches the other screens in the background, so they open at once and still open offline. */
export async function loadInBackground(screens: (() => Promise<unknown>)[]) {
  idle = true
  await Promise.allSettled(screens.map((load) => load()))
  idle = false
}
