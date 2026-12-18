/**
 *   GET  /api/discover           the last AI picks (kept, so they survive reloads)
 *   POST /api/discover           ask the AI for fresh picks based on your ratings
 *   POST /api/discover/resolve   attach artwork and ids to picks still missing them
 *
 * Generation and resolution are separate calls because together they can
 * outrun Netlify's 10-second limit.
 */
import type { Config } from '@netlify/functions'
import type { AiPick, DiscoverState, Kind, Title } from '../../shared/types.ts'
import { titleKey } from '../../shared/progress.ts'
import { toKind, toYear } from '../../shared/normalize.ts'
import { requireEditor, requireReader } from '../lib/auth.ts'
import { aiConfigured, askAI, extractJSON } from '../lib/ai.ts'
import { identify } from '../lib/catalog.ts'
import { getMeta, listTitles, setMeta } from '../lib/db.ts'
import { HttpError, clientIp, handler, json, mapLimit, methodNotAllowed, pathAfter, readJson } from '../lib/http.ts'
import { enforce } from '../lib/rateLimit.ts'

type Stored = DiscoverState

const KEY = 'discover'

function tasteProfile(lib: Title[]): string {
  const by = (n: number) => lib.filter((t) => t.rating === n).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((t) => t.title)
  const loved = by(5)
  const liked = by(4)
  const disliked = [...by(1), ...by(2)]
  const watching = lib.filter((t) => t.status === 'watching').map((t) => t.title)
  const genres = new Map<string, number>()
  for (const t of lib) if (t.rating >= 4 || t.status === 'completed') for (const g of t.genres) genres.set(g, (genres.get(g) ?? 0) + (t.rating || 3))
  const topGenres = [...genres.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([g]) => g)
  const recentDone = lib
    .filter((t) => t.status === 'completed' && !t.rating)
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    .slice(0, 12)
    .map((t) => t.title)
  return [
    loved.length && `LOVED (5★) — weight these most: ${loved.slice(0, 20).join('; ')}`,
    liked.length && `Liked (4★): ${liked.slice(0, 20).join('; ')}`,
    disliked.length && `Disliked (1–2★) — avoid anything like these: ${disliked.slice(0, 10).join('; ')}`,
    watching.length && `Currently watching: ${watching.slice(0, 10).join('; ')}`,
    recentDone.length && `Recently finished (unrated): ${recentDone.join('; ')}`,
    topGenres.length && `Favourite genres: ${topGenres.join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n')
}

const FOCUS: Record<string, string> = {
  any: 'a mix of movies, series and anime',
  movie: 'movies only (no series)',
  series: 'live-action TV series only',
  anime: 'anime only (series or films)',
  hidden: 'lesser-known hidden gems, avoiding the most famous titles',
}

async function generate(req: Request): Promise<Response> {
  await requireEditor(req)
  await enforce({ bucket: 'ai', key: clientIp(req), limit: 20, windowSeconds: 10 * 60 })
  if (!aiConfigured()) throw new HttpError(503, 'ai_not_configured', 'No AI provider key is set on the server.')
  const body = await readJson<{ focus?: unknown; count?: unknown }>(req)
  const focus = typeof body.focus === 'string' && body.focus in FOCUS ? body.focus : 'any'
  const count = Math.min(16, Math.max(4, Number(body.count) || 12))

  const lib = await listTitles()
  const owned = new Set(lib.map((t) => titleKey(t.title)))
  const prev = await getMeta<Stored>(KEY)
  const seen = [...lib.map((t) => t.title), ...(prev?.picks ?? []).map((p) => p.title)]
  const prompt = `Recommend ${count} titles for this viewer: ${FOCUS[focus]}.

Their taste:
${tasteProfile(lib) || 'No ratings yet — suggest widely acclaimed crowd-pleasers.'}

Never suggest anything already in this list: ${seen.slice(0, 250).join('; ')}

For each pick, "reason" must name a specific title they rated highly that it resembles, in one short sentence.
Return a JSON array: [{"title":"…","year":2019,"kind":"movie|series|anime-series|anime-movie","reason":"…"}]`

  let text: string
  let provider: string
  try {
    ;({ text, provider } = await askAI(prompt, 8500))
  } catch (err) {
    throw new HttpError(502, 'ai_unavailable', err instanceof Error ? err.message : 'AI unavailable')
  }
  let parsed: unknown
  try {
    parsed = extractJSON(text)
  } catch {
    throw new HttpError(502, 'ai_bad_answer', 'The AI answered with something unreadable — try again.')
  }
  const list = (Array.isArray(parsed) ? parsed : []) as Record<string, unknown>[]
  const picks: AiPick[] = list
    .filter((r) => typeof r?.title === 'string' && !owned.has(titleKey(r.title as string)))
    .slice(0, count)
    .map((r) => ({
      title: String(r.title).slice(0, 200),
      kind: toKind(r.kind ?? r.category),
      year: toYear(r.year),
      genres: [],
      overview: '',
      poster: null,
      backdrop: null,
      score: null,
      tmdbId: null,
      tmdbType: null,
      tvmazeId: null,
      anilistId: null,
      malId: null,
      reason: String(r.reason ?? r.whyYouLikeIt ?? '').slice(0, 300),
      source: 'ai',
      resolved: false,
    }))
  const stored: Stored = { picks, generatedAt: new Date().toISOString(), provider, focus }
  await setMeta(KEY, stored)
  return json(stored)
}

async function resolve(req: Request): Promise<Response> {
  await requireEditor(req)
  const stored = await getMeta<Stored>(KEY)
  if (!stored) return json({ picks: [], remaining: 0 })
  const pending = stored.picks.filter((p) => !p.resolved)
  const deadline = Date.now() + 8000
  await mapLimit(
    pending,
    6,
    async (p) => {
      const match = await identify(p.title, { kind: p.kind as Kind, year: p.year })
      if (match) Object.assign(p, { ...match, title: match.title, reason: p.reason, source: 'ai', resolved: true })
      else p.resolved = true // no match anywhere: keep the AI's text, stop retrying
    },
    deadline,
  )
  // Two picks can resolve to the same catalogue entry.
  const seen = new Set<string>()
  stored.picks = stored.picks.filter((p) => {
    const k = p.tmdbId ? `t${p.tmdbType}${p.tmdbId}` : p.anilistId ? `a${p.anilistId}` : titleKey(p.title)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  await setMeta(KEY, stored)
  return json({ ...stored, remaining: stored.picks.filter((p) => !p.resolved).length })
}

export default handler(async (req) => {
  const action = pathAfter(req, '/api/discover')
  if (action === 'resolve') {
    if (req.method !== 'POST') return methodNotAllowed(['POST'])
    return resolve(req)
  }
  if (req.method === 'GET') {
    await requireReader(req)
    return json((await getMeta<Stored>(KEY)) ?? { picks: [], generatedAt: null, provider: null, focus: 'any' })
  }
  if (req.method === 'POST') return generate(req)
  return methodNotAllowed(['GET', 'POST'])
})

export const config: Config = { path: ['/api/discover', '/api/discover/*'] }
