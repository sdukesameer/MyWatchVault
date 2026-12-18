/**
 * The vault itself.
 *
 *   GET    /api/titles            every title (public unless PUBLIC_READ=false)
 *   POST   /api/titles            add one, enriched from the catalogue
 *   PATCH  /api/titles/:id        change fields
 *   DELETE /api/titles/:id        remove
 *   POST   /api/titles/bulk       { ids, action, value } — status, delete, tag
 */
import type { Config } from '@netlify/functions'
import type { Status, Title, TitlePatch } from '../../shared/types.ts'
import { STATUSES } from '../../shared/types.ts'
import { applyStatus, titleKey } from '../../shared/progress.ts'
import { toTags, toTitle } from '../../shared/normalize.ts'
import { isEditor, requireEditor, requireReader } from '../lib/auth.ts'
import { deleteTitles, getTitle, getTitles, listTitles, upsertTitles } from '../lib/db.ts'
import { HttpError, fail, handler, json, methodNotAllowed, notFound, pathAfter, readJson } from '../lib/http.ts'
import { refreshTitle } from '../lib/refresh.ts'

const PATCHABLE: (keyof TitlePatch)[] = [
  'title', 'kind', 'status', 'year', 'genres', 'overview', 'poster', 'backdrop', 'rating', 'seasons', 'tags', 'notes',
  'hasNew', 'rewatchCount', 'runtime', 'completedAt',
]

function sameTitle(a: Title, b: Title): boolean {
  if (a.tmdbId && a.tmdbId === b.tmdbId && a.tmdbType === b.tmdbType) return true
  if (a.anilistId && a.anilistId === b.anilistId) return true
  return titleKey(a.title) === titleKey(b.title) && a.kind === b.kind && (!a.year || !b.year || a.year === b.year)
}

async function create(req: Request): Promise<Response> {
  await requireEditor(req)
  const body = await readJson<{ candidate?: unknown; status?: unknown; rating?: unknown }>(req)
  const now = new Date().toISOString()
  const base = toTitle({ ...(body.candidate as object), id: undefined, status: body.status, rating: body.rating, addedAt: now, updatedAt: now, syncedAt: null }, now)
  if (!base) throw new HttpError(400, 'invalid_title', 'A title is required.')

  const existing = (await listTitles()).find((t) => sameTitle(t, base))
  if (existing) return json({ error: 'duplicate', detail: `“${existing.title}” is already in your vault.`, id: existing.id }, { status: 409 })

  // Fill in seasons, artwork and air dates now, so the card is complete the
  // moment it appears. A catalogue outage still saves the title; the sync
  // picks it up later.
  let title = base
  try {
    title = (await refreshTitle(base, now)).title
  } catch (err) {
    console.warn('[titles] enrichment failed, saving bare title:', err instanceof Error ? err.message : err)
  }
  // Added as already watched: fill in every episode so stats and progress agree.
  if (title.status === 'completed') title = { ...title, ...applyStatus(title, 'completed', now) }
  await upsertTitles([title])
  return json(title, { status: 201 })
}

async function patch(req: Request, id: string): Promise<Response> {
  await requireEditor(req)
  const current = await getTitle(id)
  if (!current) return notFound()
  const body = await readJson<Record<string, unknown>>(req)
  const changes: Record<string, unknown> = {}
  for (const k of PATCHABLE) if (k in body) changes[k] = body[k]
  const now = new Date().toISOString()
  const next = toTitle({ ...current, ...changes, id: current.id, updatedAt: now }, now)
  if (!next) throw new HttpError(400, 'invalid_title')
  await upsertTitles([next])
  return json(next)
}

/**
 * Re-links a title to a different catalogue entry: the pick supplies the
 * name, ids and artwork; status, rating, notes, tags and watched episodes stay.
 */
async function rematch(req: Request, id: string): Promise<Response> {
  await requireEditor(req)
  const current = await getTitle(id)
  if (!current) return notFound()
  const body = await readJson<{ candidate?: unknown }>(req)
  const now = new Date().toISOString()
  const pick = toTitle({ ...(body.candidate as object), id: undefined, addedAt: now, updatedAt: now, syncedAt: null }, now)
  if (!pick || !(pick.tmdbId || pick.anilistId || pick.tvmazeId)) throw new HttpError(400, 'invalid_candidate', 'Pick a result from the catalogue.')

  const clash = (await listTitles()).find((t) => t.id !== id && sameTitle(t, pick))
  if (clash) return json({ error: 'duplicate', detail: `“${clash.title}” is already in your vault.`, id: clash.id }, { status: 409 })

  let next: Title = {
    ...current,
    title: pick.title,
    kind: pick.kind,
    year: pick.year,
    tmdbId: pick.tmdbId,
    tmdbType: pick.tmdbType,
    anilistId: pick.anilistId,
    tvmazeId: pick.tvmazeId,
    malId: pick.malId,
    poster: pick.poster,
    backdrop: pick.backdrop,
    genres: pick.genres.length ? pick.genres : current.genres,
    overview: pick.overview || current.overview,
    score: pick.score,
    nextEpisode: null,
    airStatus: null,
    hasNew: false,
    // Treated as a first look, so the new show's episodes aren't flagged as "new".
    syncedAt: null,
    updatedAt: now,
  }
  // Netlify stops a request at 10s. If the catalogue is slow, save the new link
  // now (syncedAt stays empty, so the next sync finishes the details).
  try {
    const refreshed = await Promise.race([
      refreshTitle(next, now),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
    ])
    if (refreshed) next = refreshed.title
  } catch (err) {
    console.warn('[titles] rematch enrichment failed; the sync will finish it:', err instanceof Error ? err.message : err)
  }
  // Finished before the re-link: the real episode list counts as watched too.
  if (current.status === 'completed') next = { ...next, ...applyStatus(next, 'completed', now) }
  await upsertTitles([next])
  return json(next)
}

async function bulk(req: Request): Promise<Response> {
  await requireEditor(req)
  const body = await readJson<{ ids?: unknown; action?: unknown; value?: unknown }>(req)
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 5000) : []
  if (!ids.length) throw new HttpError(400, 'no_ids')
  if (body.action === 'delete') {
    await deleteTitles(ids)
    return json({ deleted: ids.length })
  }
  const now = new Date().toISOString()
  const titles = await getTitles(ids)
  let updated: Title[]
  if (body.action === 'status') {
    const status = String(body.value) as Status
    if (!STATUSES.includes(status)) throw new HttpError(400, 'invalid_status')
    updated = titles.map((t) => ({ ...t, ...applyStatus(t, status, now), updatedAt: now }))
  } else if (body.action === 'addTag' || body.action === 'removeTag') {
    const tags = toTags(body.value)
    updated = titles.map((t) => ({
      ...t,
      tags: body.action === 'addTag' ? [...new Set([...t.tags, ...tags])] : t.tags.filter((x) => !tags.includes(x)),
      updatedAt: now,
    }))
  } else throw new HttpError(400, 'invalid_action')
  await upsertTitles(updated)
  return json({ titles: updated })
}

/** Notes are personal: visitors get everything else. */
const forViewer = (t: Title): Title => (t.notes ? { ...t, notes: '' } : t)

export default handler(async (req) => {
  const rest = pathAfter(req, '/api/titles')
  if (!rest) {
    if (req.method === 'GET') {
      await requireReader(req)
      const all = await listTitles()
      return json((await isEditor(req)) ? all : all.map(forViewer))
    }
    if (req.method === 'POST') return create(req)
    return methodNotAllowed(['GET', 'POST'])
  }
  if (rest === 'bulk') {
    if (req.method !== 'POST') return methodNotAllowed(['POST'])
    return bulk(req)
  }
  const re = /^([a-zA-Z0-9_-]{1,64})\/rematch$/.exec(rest)
  if (re) {
    if (req.method !== 'POST') return methodNotAllowed(['POST'])
    return rematch(req, re[1])
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(rest)) return fail(400, 'invalid_id')
  if (req.method === 'GET') {
    await requireReader(req)
    const t = await getTitle(rest)
    if (!t) return notFound()
    return json((await isEditor(req)) ? t : forViewer(t))
  }
  if (req.method === 'PATCH') return patch(req, rest)
  if (req.method === 'DELETE') {
    await requireEditor(req)
    await deleteTitles([rest])
    return json({ deleted: 1 })
  }
  return methodNotAllowed(['GET', 'PATCH', 'DELETE'])
})

export const config: Config = { path: ['/api/titles', '/api/titles/*'] }
