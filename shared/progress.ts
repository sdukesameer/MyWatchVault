/**
 * Watch-progress rules, shared by the UI (optimistic updates) and the server
 * (sync). Pure functions only: no I/O, no Date.now() unless passed in.
 */
import type { Kind, Season, Status, Title, TitlePatch } from './types.ts'

export const isEpisodic = (kind: Kind) => kind === 'series' || kind === 'anime-series'
export const isAnime = (kind: Kind) => kind === 'anime-series' || kind === 'anime-movie'

const int = (v: unknown) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Episodes out so far in this season. */
export const airedIn = (s: Season) => (s.aired !== undefined && s.aired !== null ? int(s.aired) : int(s.total))

export const watchedCount = (t: Pick<Title, 'seasons'>) => t.seasons.reduce((n, s) => n + int(s.watched), 0)
export const totalCount = (t: Pick<Title, 'seasons'>) => t.seasons.reduce((n, s) => n + int(s.total), 0)
export const airedCount = (t: Pick<Title, 'seasons'>) => t.seasons.reduce((n, s) => n + airedIn(s), 0)

/** Released episodes you have not seen yet. */
export const unwatchedAired = (t: Pick<Title, 'seasons'>) =>
  t.seasons.reduce((n, s) => n + Math.max(0, airedIn(s) - int(s.watched)), 0)

/** 0..1, against the known total (or the aired count when the total is unknown). */
export function progress(t: Pick<Title, 'seasons' | 'kind' | 'status'>): number {
  if (!isEpisodic(t.kind)) return t.status === 'completed' ? 1 : 0
  const total = totalCount(t) || airedCount(t)
  if (!total) return t.status === 'completed' ? 1 : 0
  return Math.min(1, watchedCount(t) / total)
}

export type EpisodeState = 'watched' | 'aired' | 'unaired'

/**
 * One state per episode, in order, for drawing progress as ticks. Null when
 * that can't be drawn honestly: films, an unknown season length, or more than
 * `max` episodes.
 */
export function episodeStrip(t: Pick<Title, 'seasons' | 'kind'>, max: number): EpisodeState[] | null {
  if (!isEpisodic(t.kind) || !t.seasons.length || t.seasons.some((s) => !int(s.total)) || totalCount(t) > max) return null
  return [...t.seasons]
    .sort((a, b) => a.number - b.number)
    .flatMap((s) => Array.from({ length: int(s.total) }, (_, i): EpisodeState => (i < int(s.watched) ? 'watched' : i < airedIn(s) ? 'aired' : 'unaired')))
}

/** The next episode to watch, or null when everything released is watched. */
export function nextUp(t: Pick<Title, 'seasons' | 'kind'>): { season: number; episode: number; seasonCount: number } | null {
  if (!isEpisodic(t.kind)) return null
  const seasons = [...t.seasons].sort((a, b) => a.number - b.number)
  for (const s of seasons) {
    const aired = airedIn(s)
    const watched = int(s.watched)
    // Unknown count: there is always "one more" until the user says otherwise.
    if (!s.total && !s.aired) return { season: s.number, episode: watched + 1, seasonCount: seasons.length }
    if (watched < aired) return { season: s.number, episode: watched + 1, seasonCount: seasons.length }
  }
  return null
}

/** "S2", or the year itself for catalogues that number seasons by year (Bleach's "2004"). */
export const seasonTag = (season: number) => (season >= 1900 ? String(season) : `S${season}`)

export const episodeLabel = (n: { season: number; episode: number; seasonCount: number }) =>
  n.seasonCount > 1 || n.season > 1 ? `${seasonTag(n.season)} · E${n.episode}` : `Episode ${n.episode}`

/** True when every known episode is watched and the show has finished airing. */
function everythingWatched(seasons: Season[]): boolean {
  if (!seasons.length) return false
  return seasons.every((s) => int(s.total) > 0 && int(s.watched) >= int(s.total))
}

/**
 * What status a title should have after its progress changed. Finishing the
 * last episode completes it; starting one moves it to watching; on-hold and
 * dropped are the user's call and are left alone unless it was just finished.
 */
export function statusAfter(prev: Status, seasons: Season[], ongoing: boolean): Status {
  const watched = seasons.reduce((n, s) => n + int(s.watched), 0)
  if (everythingWatched(seasons) && !ongoing) return 'completed'
  if (watched === 0) return prev === 'watching' || prev === 'completed' ? 'plan-to-watch' : prev
  if (prev === 'on-hold' || prev === 'dropped') return prev
  return 'watching'
}

const isOngoing = (t: Pick<Title, 'airStatus' | 'nextEpisode'>) =>
  Boolean(t.nextEpisode) || /returning|releasing|airing|production|running/i.test(t.airStatus ?? '')

function withProgress(t: Title, seasons: Season[], now: string): TitlePatch {
  const status = statusAfter(t.status, seasons, isOngoing(t))
  const patch: TitlePatch = { seasons, status }
  if (status === 'completed' && t.status !== 'completed') patch.completedAt = now
  // Caught up on everything released: nothing new to flag any more.
  if (unwatchedAired({ seasons }) === 0) patch.hasNew = false
  return patch
}

/** +1 episode on the next unwatched season. Null when there is nothing to bump. */
export function bumpEpisode(t: Title, now: string): TitlePatch | null {
  const next = nextUp(t)
  if (!next) return null
  const seasons = t.seasons.map((s) => (s.number === next.season ? { ...s, watched: next.episode } : { ...s }))
  return withProgress(t, seasons, now)
}

/** Set a season's watched count directly (tapping episode N marks 1..N watched). */
export function setWatched(t: Title, seasonNumber: number, watched: number, now: string): TitlePatch {
  const seasons = t.seasons.map((s) => {
    if (s.number === seasonNumber) {
      const cap = int(s.total) || Number.MAX_SAFE_INTEGER
      return { ...s, watched: Math.max(0, Math.min(cap, Math.floor(watched))) }
    }
    // Marking into a later season implies the earlier ones are done.
    if (s.number < seasonNumber && watched > 0 && int(s.total)) return { ...s, watched: int(s.total) }
    return { ...s }
  })
  return withProgress(t, seasons, now)
}

/** Mark everything released as watched (or the whole film). */
export function markAllWatched(t: Title, now: string): TitlePatch {
  if (!isEpisodic(t.kind)) {
    return { status: 'completed', completedAt: t.completedAt ?? now, hasNew: false }
  }
  const seasons = t.seasons.map((s) => ({ ...s, watched: airedIn(s) || int(s.total) || int(s.watched) }))
  return withProgress(t, seasons, now)
}

/**
 * Applies a status the user chose, with the progress that implies: completing
 * a series fills in every episode, so stats and "up next" agree with it.
 */
export function applyStatus(t: Title, status: Status, now: string): TitlePatch {
  if (status === 'completed') {
    const patch = markAllWatched(t, now)
    return { ...patch, status: 'completed', completedAt: t.completedAt ?? now }
  }
  return { status }
}

/**
 * Merges a catalogue's season list into what the user has tracked, keeping
 * their watched counts. Returns the merged list and whether new episodes
 * appeared that the user has not seen.
 */
export function mergeSeasons(
  tracked: Season[],
  fresh: Season[],
): { seasons: Season[]; gainedEpisodes: number } {
  if (!fresh.length) return { seasons: tracked, gainedEpisodes: 0 }
  const byNumber = new Map(tracked.map((s) => [s.number, s]))
  let gained = 0
  const merged: Season[] = fresh.map((f) => {
    const old = byNumber.get(f.number)
    byNumber.delete(f.number)
    const before = old ? airedIn(old) : 0
    const after = airedIn(f)
    if (after > before) gained += after - before
    const watched = Math.min(int(old?.watched), int(f.total) || Number.MAX_SAFE_INTEGER)
    const season: Season = { number: f.number, watched, total: int(f.total) }
    if (f.aired !== undefined && f.aired !== f.total) season.aired = int(f.aired)
    return season
  })
  // Seasons the user tracked that the catalogue does not list (specials,
  // manual entries) are kept rather than silently dropped with their progress.
  for (const rest of byNumber.values()) if (int(rest.watched) > 0) merged.push(rest)
  merged.sort((a, b) => a.number - b.number)
  return { seasons: merged, gainedEpisodes: gained }
}

type Identity = Pick<Title, 'title' | 'kind' | 'year' | 'tmdbId' | 'tmdbType' | 'anilistId'>

/**
 * Whether two entries are the same work. Catalogue ids decide when both sides have them; otherwise
 * the name, unless one is a film and the other a series or their years are apart. A name alone would
 * mix up remakes, like the One Piece anime and the live-action series.
 */
export function sameWork(a: Identity, b: Identity): boolean {
  const tmdb = a.tmdbId && b.tmdbId && a.tmdbType === b.tmdbType
  const ani = a.anilistId && b.anilistId
  if ((tmdb && a.tmdbId === b.tmdbId) || (ani && a.anilistId === b.anilistId)) return true
  if (tmdb || ani) return false
  if (a.year && b.year && Math.abs(a.year - b.year) > 1) return false
  return isEpisodic(a.kind) === isEpisodic(b.kind) && titleKey(a.title) === titleKey(b.title)
}

/** Finds the vault's own copy of a work quickly, by the same rule as `sameWork`. */
export function workIndex<T extends Identity>(titles: T[]) {
  const byId = new Map<string, T>()
  const byName = new Map<string, T[]>()
  const idsOf = (t: Identity) => [t.tmdbId && `tmdb:${t.tmdbType}:${t.tmdbId}`, t.anilistId && `anilist:${t.anilistId}`].filter((k) => typeof k === 'string')
  const add = (t: T) => {
    for (const k of idsOf(t)) if (!byId.has(k)) byId.set(k, t)
    const name = titleKey(t.title)
    byName.set(name, [...(byName.get(name) ?? []), t])
  }
  titles.forEach(add)
  return {
    add,
    find: (c: Identity): T | undefined =>
      idsOf(c).map((k) => byId.get(k)).find(Boolean) ?? byName.get(titleKey(c.title))?.find((t) => sameWork(t, c)),
  }
}

/** Case/punctuation-insensitive key for matching titles across sources. Keeps every script: an a-z filter gave all Japanese, Hindi or Bangla titles the same empty key. */
export const titleKey = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '') || s.trim().toLowerCase()
