import type { Kind, Status, Title } from '@shared/types'
import { closest, fold } from '@shared/fuzzy'
import { isEpisodic, nextUp, unwatchedAired, watchedCount } from '@shared/progress'

const byRecent = (a: Title, b: Title) => b.updatedAt.localeCompare(a.updatedAt)

/** In progress, most recently touched first. */
export const continueWatching = (ts: Title[]) => ts.filter((t) => t.status === 'watching').sort(byRecent)

/** Followed titles with released episodes you haven't seen that turned up in a sync. */
export const newEpisodes = (ts: Title[]) => ts.filter((t) => t.hasNew && t.status !== 'dropped').sort(byRecent)

/** Episodes out now that you haven't watched, on shows you're following. */
export const availableNow = (ts: Title[]) =>
  ts
    .filter((t) => isEpisodic(t.kind) && (t.status === 'watching' || t.status === 'on-hold' || t.hasNew) && unwatchedAired(t) > 0 && nextUp(t))
    .sort((a, b) => Number(b.hasNew) - Number(a.hasNew) || byRecent(a, b))

/** Upcoming releases within `days`, soonest first. */
export function airing(ts: Title[], days: number, now = Date.now()) {
  const from = now / 1000 - 6 * 3600 // keep things that aired in the last few hours
  const to = now / 1000 + days * 86400
  return ts
    .filter((t) => t.status !== 'dropped' && t.nextEpisode && t.nextEpisode.airingAt >= from && t.nextEpisode.airingAt <= to)
    .sort((a, b) => a.nextEpisode!.airingAt - b.nextEpisode!.airingAt)
}

/** What to start next: best-rated things on the watchlist first. */
export const watchlist = (ts: Title[]) =>
  ts.filter((t) => t.status === 'plan-to-watch').sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.addedAt.localeCompare(a.addedAt))

export const recentlyCompleted = (ts: Title[]) =>
  ts
    .filter((t) => t.status === 'completed')
    .sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt))

// ── library filtering ────────────────────────────────────────────────────

export type KindFilter = 'all' | 'series' | 'movie' | 'anime'
export type SortKey = 'recent' | 'updated' | 'title' | 'rating' | 'score' | 'year' | 'progress'

export interface LibraryFilter {
  q: string
  kind: KindFilter
  status: Status | 'all' | 'new'
  genre: string
  minRating: number
  sort: SortKey
}

export const kindMatches = (k: Kind, f: KindFilter) =>
  f === 'all' || (f === 'anime' ? k.startsWith('anime') : f === 'movie' ? k === 'movie' : k === 'series')

const inFilters = (t: Title, f: LibraryFilter) =>
  kindMatches(t.kind, f.kind) &&
  (f.status === 'all' || (f.status === 'new' ? t.hasNew : t.status === f.status)) &&
  (!f.genre || t.genres.includes(f.genre)) &&
  (!f.minRating || t.rating >= f.minRating)

/** For a search with no real match, probably a typo: the closest names within the other filters, best first. */
export const closestInLibrary = (ts: Title[], f: LibraryFilter) => closest(f.q, ts.filter((t) => inFilters(t, f)))

export function filterLibrary(ts: Title[], f: LibraryFilter): Title[] {
  const q = f.q.trim().toLowerCase()
  const folded = fold(q)
  const out = ts.filter(
    (t) =>
      inFilters(t, f) &&
      (!q || t.title.toLowerCase().includes(q) || (folded && fold(t.title).includes(folded)) || t.tags.some((x) => x.includes(q)) || t.genres.some((g) => g.toLowerCase().includes(q)) || t.notes.toLowerCase().includes(q)),
  )
  const cmp: Record<SortKey, (a: Title, b: Title) => number> = {
    recent: (a, b) => b.addedAt.localeCompare(a.addedAt),
    updated: byRecent,
    title: (a, b) => a.title.localeCompare(b.title),
    rating: (a, b) => b.rating - a.rating || (b.score ?? 0) - (a.score ?? 0),
    score: (a, b) => (b.score ?? 0) - (a.score ?? 0),
    year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
    progress: (a, b) => watchedCount(b) - watchedCount(a),
  }
  return out.sort(cmp[f.sort])
}

export function genresOf(ts: Title[]): { genre: string; count: number }[] {
  const m = new Map<string, number>()
  for (const t of ts) for (const g of t.genres) m.set(g, (m.get(g) ?? 0) + 1)
  return [...m.entries()].map(([genre, count]) => ({ genre, count })).sort((a, b) => b.count - a.count)
}

// ── stats ────────────────────────────────────────────────────────────────

const DEFAULT_RUNTIME: Record<Kind, number> = { 'anime-series': 24, series: 45, movie: 115, 'anime-movie': 105 }

/** Minutes watched for a title, from real runtimes where known. */
export function minutesWatched(t: Title): number {
  const runtime = t.runtime || DEFAULT_RUNTIME[t.kind]
  if (!isEpisodic(t.kind)) return t.status === 'completed' ? runtime * (1 + t.rewatchCount) : 0
  return watchedCount(t) * runtime
}

export function computeStats(ts: Title[], now = new Date()) {
  const byStatus = new Map<Status, number>()
  const byKind = new Map<Kind, number>()
  const ratingDist = [0, 0, 0, 0, 0]
  let minutes = 0
  let episodes = 0
  let rated = 0
  let ratingSum = 0
  for (const t of ts) {
    byStatus.set(t.status, (byStatus.get(t.status) ?? 0) + 1)
    byKind.set(t.kind, (byKind.get(t.kind) ?? 0) + 1)
    minutes += minutesWatched(t)
    if (isEpisodic(t.kind)) episodes += watchedCount(t)
    if (t.rating) {
      ratingDist[t.rating - 1]++
      rated++
      ratingSum += t.rating
    }
  }
  // Completions per month, last 12 months.
  const monthKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`
  const months: { key: string; label: string; count: number }[] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    months.push({ key: monthKey(d), label: d.toLocaleDateString(undefined, { month: 'short' }), count: 0 })
  }
  const monthIdx = new Map(months.map((m, i) => [m.key, i]))
  for (const t of ts) {
    if (t.status !== 'completed' || !t.completedAt) continue
    const i = monthIdx.get(monthKey(new Date(t.completedAt)))
    if (i !== undefined) months[i].count++
  }
  // Genres weighted by how much of them you watched, not just how many you added.
  const genreMinutes = new Map<string, number>()
  for (const t of ts) {
    const m = minutesWatched(t)
    if (!m) continue
    for (const g of t.genres) genreMinutes.set(g, (genreMinutes.get(g) ?? 0) + m / Math.max(1, t.genres.length))
  }
  const decades = new Map<number, number>()
  for (const t of ts) if (t.year && t.status === 'completed') decades.set(Math.floor(t.year / 10) * 10, (decades.get(Math.floor(t.year / 10) * 10) ?? 0) + 1)

  return {
    total: ts.length,
    minutes,
    episodes,
    movies: ts.filter((t) => !isEpisodic(t.kind) && t.status === 'completed').length,
    avgRating: rated ? ratingSum / rated : 0,
    rated,
    byStatus,
    byKind,
    ratingDist,
    months,
    topGenres: [...genreMinutes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
    decades: [...decades.entries()].sort((a, b) => a[0] - b[0]),
    topRated: ts.filter((t) => t.rating === 5).sort(byRecent).slice(0, 12),
  }
}
