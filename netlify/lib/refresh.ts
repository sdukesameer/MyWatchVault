/**
 * Refreshes stored titles from the catalogues: artwork, ids, season and
 * episode counts, next air date, and the "new episodes" flag.
 *
 * Runs from the Sync button and, every hour, from the scheduled function, so
 * the vault stays current without anyone pressing anything.
 */
import type { Season, SyncReport, Title } from '../../shared/types.ts'
import { isEpisodic, mergeSeasons, unwatchedAired } from '../../shared/progress.ts'
import { detailsFor } from './catalog.ts'
import { countStale, saveRefreshed, staleTitles } from './db.ts'
import { mapLimit } from './http.ts'

/** How old a title's metadata may get before the background sync refreshes it. */
export const STALE_AFTER_MS = 20 * 60 * 60 * 1000

export async function refreshTitle(t: Title, now: string): Promise<{ title: Title; gained: boolean }> {
  const d = await detailsFor(t)
  if (!d) return { title: { ...t, syncedAt: now }, gained: false }

  // Half an answer must not undo what an earlier, whole one gave. A title just re-linked (no syncedAt) has
  // nothing worth keeping: its episodes belong to the old match.
  const keep = Boolean(d.partial && t.syncedAt)
  const exact = t.nextEpisode && !t.nextEpisode.dateOnly && t.nextEpisode.airingAt * 1000 > Date.parse(now)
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
    // Timed alerts need the exact time, not a bare date.
    nextEpisode: keep && exact ? t.nextEpisode : d.nextEpisode,
    airStatus: d.airStatus ?? t.airStatus,
    syncedAt: now,
  }

  let gained = false
  const out = (seasons: Season[]) => seasons.reduce((n, s) => n + (s.aired ?? s.total), 0)
  if (isEpisodic(t.kind) && d.seasons.length && !(keep && out(d.seasons) < out(t.seasons))) {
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
export async function refreshBatch(opts: { budgetMs: number; limit: number; titles?: Title[]; before?: string; skip?: number }): Promise<SyncReport> {
  const deadline = Date.now() + opts.budgetMs
  // `before`: everything not checked since then, however recent. Otherwise only what is due.
  const cutoff = opts.before ?? new Date(Date.now() - STALE_AFTER_MS).toISOString()
  const batch = opts.titles ?? (await staleTitles(opts.limit, cutoff, opts.skip))
  const now = new Date().toISOString()

  let failed = 0
  const refresh = async (t: Title) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // A lookup that hangs would run past Netlify's limit, and the whole batch would be lost with it.
    const late = new Promise<never>((_, no) => {
      timer = setTimeout(() => no(new Error(`${t.title}: took too long`)), Math.max(0, deadline - Date.now()) + 1000)
    })
    try {
      return await Promise.race([refreshTitle(t, now), late])
    } catch (err) {
      failed++
      throw err
    } finally {
      clearTimeout(timer)
    }
  }
  const results = await mapLimit(batch, 6, refresh, deadline)
  const done = results.filter((r): r is { title: Title; gained: boolean } => Boolean(r))
  // The lookups take seconds and rows are written whole, so a title edited or removed
  // meanwhile is left alone: it stays stale, and the next pass refreshes it.
  const saved = await saveRefreshed(done.map((r) => r.title))
  const unchanged = done.filter((r) => saved.has(r.title.id))

  return {
    checked: done.length,
    updated: unchanged.length,
    failed,
    newContent: unchanged.filter((r) => r.gained).map((r) => r.title.title),
    remaining: opts.titles ? batch.length - done.length : await countStale(cutoff),
  }
}
