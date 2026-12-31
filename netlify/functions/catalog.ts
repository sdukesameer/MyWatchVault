/**
 *   GET  /api/catalog/search?q=            search every source
 *   GET  /api/catalog/details?tmdbId=…     full details for a candidate
 *   GET  /api/catalog/similar?tmdbId=…     "more like this"
 *   GET  /api/catalog/trending             trending this week
 *   POST /api/catalog/identify             { items: [{ title, year?, kind? }] } → best matches
 *
 * These spend this site's TMDB quota, so they are rate-limited per address,
 * and the ones only an editor needs require the editor session.
 */
import type { Config } from '@netlify/functions'
import type { Candidate, Kind } from '../../shared/types.ts'
import { posInt, toKind, toYear } from '../../shared/normalize.ts'
import { isEditor, requireEditor, requireReader } from '../lib/auth.ts'
import { details, identify, searchLoosely, similar, trending, type Ref } from '../lib/catalog.ts'
import { HttpError, clientIp, handler, json, mapLimit, methodNotAllowed, pathAfter, readJson } from '../lib/http.ts'
import { enforce } from '../lib/rateLimit.ts'

function refFrom(url: URL): Ref {
  const p = url.searchParams
  const type = p.get('tmdbType')
  return {
    tmdbId: posInt(p.get('tmdbId')),
    tmdbType: type === 'tv' || type === 'movie' ? type : null,
    anilistId: posInt(p.get('anilistId')),
    tvmazeId: posInt(p.get('tvmazeId')),
    kind: p.get('kind') ? toKind(p.get('kind')) : undefined,
  }
}

const cacheable = (body: unknown, seconds: number) =>
  // Private: answers depend on nothing personal, but the browser cache is enough.
  json(body, { headers: { 'Cache-Control': `private, max-age=${seconds}` } })

export default handler(async (req) => {
  const action = pathAfter(req, '/api/catalog')
  const url = new URL(req.url)
  // Check who is asking before counting the request, so refused requests never
  // write a rate-limit row. Anonymous readers get a lower ceiling, which keeps the
  // shared TMDB quota for the owner's sync.
  const limited = async () => {
    const editor = await isEditor(req)
    await enforce({ bucket: editor ? 'catalog' : 'catalog-public', key: clientIp(req), limit: editor ? 600 : 120, windowSeconds: 10 * 60 })
  }

  if (action === 'identify') {
    if (req.method !== 'POST') return methodNotAllowed(['POST'])
    await requireEditor(req)
    await limited()
    const body = await readJson<{ items?: unknown }>(req)
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 30).map((r) => {
      const o = (r ?? {}) as Record<string, unknown>
      return { title: String(o.title ?? '').trim().slice(0, 200), year: toYear(o.year), kind: o.kind ? (toKind(o.kind) as Kind) : undefined }
    })
    const deadline = Date.now() + 8000
    const matches = await mapLimit(items, 6, (it) => (it.title ? identify(it.title, it) : Promise.resolve(null)), deadline)
    // `undefined` = ran out of time (retry), `null` = no convincing match.
    return json({ matches: matches.map((m) => (m === undefined ? 'pending' : m)) as (Candidate | null | 'pending')[] })
  }

  if (req.method !== 'GET') return methodNotAllowed(['GET'])

  if (action === 'search') {
    await requireEditor(req)
    await limited()
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 120)
    if (q.length < 2) return json([])
    try {
      const { results, complete } = await searchLoosely(q)
      return complete ? cacheable(results, 600) : json(results)
    } catch {
      throw new HttpError(502, 'catalogue_unreachable', 'The catalogues are unreachable right now — try again in a moment.')
    }
  }
  if (action === 'details') {
    await requireReader(req)
    await limited()
    const d = await details(refFrom(url))
    if (!d) throw new HttpError(404, 'not_found')
    return cacheable(d, 900)
  }
  if (action === 'similar') {
    await requireReader(req)
    await limited()
    return cacheable(await similar(refFrom(url)), 3600)
  }
  if (action === 'trending') {
    await requireReader(req)
    await limited()
    return cacheable(await trending(), 3600)
  }
  throw new HttpError(404, 'not_found')
})

export const config: Config = { path: '/api/catalog/*' }
