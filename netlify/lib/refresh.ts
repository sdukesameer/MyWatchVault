/**
 * Refreshes stored titles from the catalogues: artwork, ids, season and
 * episode counts, next air date, and the "new episodes" flag.
 *
 * Runs from the Sync button and, every hour, from the scheduled function, so
 * the vault stays current without anyone pressing anything.
 */
import type { SyncReport, Title } from '../../shared/types.ts'
import { isEpisodic, mergeSeasons, unwatchedAired } from '../../shared/progress.ts'
import { detailsFor } from './catalog.ts'
import { countStale, saveRefreshed, staleTitles } from './db.ts'
import { mapLimit } from './http.ts'

/** How old a title's metadata may get before the background sync refreshes it. */
export const STALE_AFTER_MS = 20 * 60 * 60 * 1000

export async function refreshTitle(t: Title, now: string): Promise<{ title: Title; gained: boolean }> {
  const d = await detailsFor(t)
  if (!d) return { title: { ...t, syncedAt: now }, gained: false }

  const next: Title = {
    ...t,
    tmdbId: t.tmdbId ?? d.tmdbId,
    tmdbType: t.tmdbType ?? d.tmdbType,
    anilistId: t.anilistId ?? d.anilistId,
    tvmazeId: t.tvmazeId ?? d.tvmazeId,
    malId: t.malId ?? d.malId,
    // Catalogue artwork wins: it is the source we can always re-resolve.
    poster: d.poster ?? t.poster,
    backdrop: d.backdrop ?? t.backdrop,
    year: t.year ?? d.year,
    genres: t.genres.length ? t.genres : d.genres,
    // v1 stored synopses cut at 150–300 characters; take the full one.
    overview: d.overview && (d.overview.length > t.overview.length || /\.\.\.$|…$/.test(t.overview)) ? d.overview : t.overview,
    score: d.score ?? t.score,
    runtime: d.runtime ?? t.runtime,
    nextEpisode: d.nextEpisode,
    airStatus: d.airStatus ?? t.airStatus,
    syncedAt: now,
  }

  let gained = false
  if (isEpisodic(t.kind) && d.seasons.length) {
    const merged = mergeSeasons(t.seasons, d.seasons)
    next.seasons = merged.seasons
    // Only news if we had looked before (a first sync "gains" everything) and
    // the user is following the show.
    gained = Boolean(t.syncedAt) && merged.gainedEpisodes > 0 && t.status !== 'plan-to-watch' && t.status !== 'dropped'
  }
  next.hasNew = isEpisodic(t.kind) ? (t.hasNew || gained) && unwatchedAired(next) > 0 : false
  return { title: next, gained: gained && next.hasNew }
}

/**
 * Refreshes the stalest titles until the time budget runs out. Netlify cuts
 * synchronous functions off at 10s, so callers loop while `remaining > 0`.
 */
export async function refreshBatch(opts: { budgetMs: number; limit: number; titles?: Title[] }): Promise<SyncReport> {
  const deadline = Date.now() + opts.budgetMs
  const cutoff = new Date(Date.now() - STALE_AFTER_MS).toISOString()
  const batch = opts.titles ?? (await staleTitles(opts.limit, cutoff))
  const now = new Date().toISOString()

  const results = await mapLimit(batch, 6, (t) => refreshTitle(t, now), deadline)
  const done = results.filter((r): r is { title: Title; gained: boolean } => Boolean(r))
  // The lookups take seconds and rows are written whole, so a title edited or removed
  // meanwhile is left alone: it stays stale, and the next pass refreshes it.
  const saved = await saveRefreshed(done.map((r) => r.title))
  const unchanged = done.filter((r) => saved.has(r.title.id))

  return {
    checked: done.length,
    updated: unchanged.length,
    newContent: unchanged.filter((r) => r.gained).map((r) => r.title.title),
    remaining: opts.titles ? batch.length - done.length : await countStale(cutoff),
  }
}
