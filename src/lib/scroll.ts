import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

const KEY = 'wv2_scroll'
const FIRST = 'default ' // the router gives the first screen of every page load this same key

/** Kept for the tab, so a refresh (or a phone dropping the page to free memory) returns to the same place. */
function readOffsets(): Map<string, number> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as [string, number][]
    const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    // A new visit, such as a tapped notification, starts at the top.
    return new Map(load?.type === 'navigate' ? saved.filter(([k]) => !k.startsWith(FIRST)) : saved)
  } catch {
    return new Map()
  }
}
const offsets = readOffsets()

/** Goes to `y`, waiting for the page to grow tall enough. Stops when the reader scrolls or after 3 s. */
function restore(y: number, done: () => void): () => void {
  const go = () => {
    window.scrollTo(0, y)
    if (window.scrollY >= y - 1) stop()
  }
  const grown = new ResizeObserver(go)
  const timer = setTimeout(() => stop(), 3000)
  const moves = ['wheel', 'touchstart', 'keydown'] as const
  const end = () => {
    grown.disconnect()
    clearTimeout(timer)
    moves.forEach((m) => window.removeEventListener(m, stop))
  }
  function stop() {
    end()
    done()
  }
  moves.forEach((m) => window.addEventListener(m, stop, { passive: true }))
  grown.observe(document.body)
  go()
  return end
}

/** New screens open at the top; Back, Forward and refresh return to where you were. */
export function useScrollMemory() {
  const { key, pathname } = useLocation()
  const type = useNavigationType()
  const shown = useRef(pathname)
  // The browser restores before the screen has rendered, so it would land in the wrong place.
  useEffect(() => {
    window.history.scrollRestoration = 'manual'
    const keep = () => sessionStorage.setItem(KEY, JSON.stringify([...offsets].slice(-50)))
    window.addEventListener('pagehide', keep)
    return () => window.removeEventListener('pagehide', keep)
  }, [])
  useLayoutEffect(() => {
    const id = `${key} ${pathname}`
    const save = () => void offsets.set(id, window.scrollY)
    const follow = () => {
      save()
      window.addEventListener('scroll', save, { passive: true })
    }
    let cancel = () => {}
    if (type === 'POP') cancel = restore(offsets.get(id) ?? 0, follow)
    else {
      if (pathname !== shown.current) window.scrollTo(0, 0)
      follow()
    }
    shown.current = pathname
    return () => {
      cancel()
      window.removeEventListener('scroll', save)
    }
  }, [key, pathname, type])
}

/** The browser tab and history entry carry the screen's name. */
export function usePageTitle(name: string | undefined) {
  useEffect(() => {
    if (name) document.title = name === 'Home' ? 'WatchVault' : `${name} · WatchVault`
  }, [name])
}
