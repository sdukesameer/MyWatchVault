import type { Kind, Status } from '@shared/types'

export const KIND_LABEL: Record<Kind, string> = {
  'anime-series': 'Anime',
  'anime-movie': 'Anime film',
  series: 'Series',
  movie: 'Movie',
}

export const STATUS_LABEL: Record<Status, string> = {
  watching: 'Watching',
  'plan-to-watch': 'Plan to watch',
  completed: 'Completed',
  'on-hold': 'On hold',
  dropped: 'Dropped',
}

/** Tailwind classes per status: dot/text colour and a soft background. */
export const STATUS_TONE: Record<Status, { text: string; bg: string; dot: string }> = {
  watching: { text: 'text-watching', bg: 'bg-watching/10', dot: 'bg-watching' },
  'plan-to-watch': { text: 'text-plan', bg: 'bg-plan/10', dot: 'bg-plan' },
  completed: { text: 'text-completed', bg: 'bg-completed/10', dot: 'bg-completed' },
  'on-hold': { text: 'text-hold', bg: 'bg-hold/10', dot: 'bg-hold' },
  dropped: { text: 'text-dropped', bg: 'bg-dropped/10', dot: 'bg-dropped' },
}

/**
 * Asks TMDB's CDN for the size actually displayed instead of always w500 —
 * a 160px card needs a fraction of the bytes. Other hosts are returned as is.
 */
/** True only when the URL's host really is TMDB's image CDN. */
export function isTmdbImage(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname === 'image.tmdb.org'
  } catch {
    return false
  }
}

export function sized(url: string | null | undefined, width: 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original'): string | null {
  if (!url) return null
  if (!isTmdbImage(url)) return url
  return url.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)[a-z0-9]+\//, `$1${width}/`)
}

/** Deterministic hue for a title with no artwork, so placeholders differ. */
export function hueOf(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h % 360
}

export function relativeDay(unixSeconds: number, now = Date.now()): string {
  const d = new Date(unixSeconds * 1000)
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((startOf(d) - startOf(new Date(now))) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  if (diff > 1 && diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' })
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

/** For the middle of a sentence: "airs tomorrow", but "airs Saturday". */
export const relativeDayInline = (unixSeconds: number, now = Date.now()) =>
  relativeDay(unixSeconds, now).replace(/^(Today|Tomorrow|Yesterday)$/, (d) => d.toLowerCase())

export const timeOf = (unixSeconds: number) => new Date(unixSeconds * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** The clock time of an air date, or "Time TBA" when the catalogue only gave the day. */
export const airTime = (ne: { airingAt: number; dateOnly?: boolean }) => (ne.dateOnly ? 'Time TBA' : timeOf(ne.airingAt))

/** "in 3h", "in 2 days" */
export function countdown(unixSeconds: number, now = Date.now()): string {
  const s = unixSeconds - now / 1000
  if (s <= 0) return 'out now'
  const h = s / 3600
  if (h < 1) return `in ${Math.max(1, Math.round(s / 60))} min`
  if (h < 36) return `in ${Math.round(h)}h`
  return `in ${Math.round(h / 24)} days`
}

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never'
  const s = (now - Date.parse(iso)) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${plural(Math.round(s / 86400), 'day')} ago`
}

export const plural = (n: number, word: string, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`
