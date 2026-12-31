/**
 * Every metadata source, behind one normalised interface, run server-side.
 *
 * v1 did all of this in the browser by fuzzy title search against five keyless
 * APIs, on every device, on every load — and stored none of the results. That
 * is why thumbnails went missing. Now lookups go by exact catalogue id where
 * one is known, run once on the server, and the poster/backdrop URLs are saved
 * with the title.
 *
 * Sources:
 *  - TMDB (key): movies and TV, including anime. Season breakdowns, posters,
 *    backdrops, next-episode dates.
 *  - AniList (keyless GraphQL): anime, with the exact next-episode air time.
 *  - TVmaze (keyless): TV fallback when there is no TMDB key, and exact air
 *    times for TV episodes.
 */
import type { Candidate, Details, Kind, NextEpisode, Season, Title } from '../../shared/types.ts'
import { closeness, corrected, withoutSeason } from '../../shared/fuzzy.ts'
import { titleKey } from '../../shared/progress.ts'
import { toGenres } from '../../shared/normalize.ts'
import { env } from './env.ts'

// ── transport ────────────────────────────────────────────────────────────

class Upstream extends Error {}

/**
 * Hosts that told us to back off (429) are skipped until their Retry-After
 * passes, instead of being retried into a longer ban. AniList in particular
 * allows only 30 requests a minute; TMDB covers anime too, so skipping it is
 * cheap.
 */
const coolUntil = new Map<string, number>()

async function getJSON<T>(
  url: string,
  { timeoutMs = 7000, retries = 1, init }: { timeoutMs?: number; retries?: number; init?: RequestInit } = {},
): Promise<T | null> {
  const host = new URL(url).host
  if ((coolUntil.get(host) ?? 0) > Date.now()) throw new Upstream(`${host}: cooling down after a rate limit`)
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeoutMs)
    try {
      const res = await fetch(url, { ...init, signal: ctl.signal, headers: { Accept: 'application/json', ...init?.headers } })
      if (res.status === 404) return null
      if (res.status === 429) {
        const wait = Math.min(120, Number(res.headers.get('retry-after')) || 60)
        coolUntil.set(host, Date.now() + wait * 1000)
        throw new Upstream(`${host}: rate limited for ${wait}s`)
      }
      if (res.status >= 500) throw new Upstream(`HTTP ${res.status}`)
      if (!res.ok) return null
      return (await res.json()) as T
    } catch (err) {
      if (attempt >= retries || (coolUntil.get(host) ?? 0) > Date.now()) {
        throw new Upstream(`${new URL(url).host}: ${err instanceof Error ? err.message : err}`)
      }
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)))
    } finally {
      clearTimeout(timer)
    }
  }
}

/** Small per-instance cache: warm functions answer repeat lookups instantly. */
const memo = new Map<string, { at: number; value: unknown }>()
/** A loader marks `ctx.partial` when a source failed, so the answer isn't kept. */
async function cached<T>(key: string, ttlMs: number, load: (ctx: { partial: boolean }) => Promise<T>): Promise<T> {
  const hit = memo.get(key)
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T
  const ctx = { partial: false }
  const value = await load(ctx)
  if (ctx.partial) return value
  if (memo.size > 500) memo.delete(memo.keys().next().value as string)
  memo.set(key, { at: Date.now(), value })
  return value
}

const year = (d?: string | null) => {
  const y = Number(String(d ?? '').slice(0, 4))
  return y > 1880 ? y : null
}
/** Strips markup down to plain text. Tags are removed until none remain, and `&amp;` is decoded last so it can't form a new entity. */
const clip = (s: unknown, n = 600) => {
  let text = String(s ?? '').replace(/<br\s*\/?>/gi, '\n')
  for (let prev = ''; prev !== text; ) {
    prev = text
    text = text.replace(/<[^<>]*>/g, '')
  }
  text = text
    .replace(/[<>]/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;|&gt;/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text.length > n ? text.slice(0, n).replace(/\s+\S*$/, '') + '…' : text
}
const score10 = (n: unknown, outOf = 10) => {
  const v = Number(n)
  return Number.isFinite(v) && v > 0 ? Math.round((v / outOf) * 100) / 10 : null
}
const unixDate = (d: string) => Math.floor(Date.parse(`${d}T12:00:00Z`) / 1000)

// ── TMDB ────────────────────────────────────────────────────────────────

const TMDB = 'https://api.themoviedb.org/3'
const IMG = 'https://image.tmdb.org/t/p'
export const hasTmdb = () => Boolean(env.tmdbKey)

function tmdb<T>(path: string, params: Record<string, string> = {}) {
  const url = new URL(TMDB + path)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  url.searchParams.set('api_key', env.tmdbKey)
  return getJSON<T>(url.toString())
}

const GENRES: Record<number, string> = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama',
  10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance',
  878: 'Science Fiction', 10770: 'TV Movie', 53: 'Thriller', 10752: 'War', 37: 'Western', 10759: 'Action & Adventure',
  10762: 'Kids', 10763: 'News', 10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk',
  10768: 'War & Politics',
}

interface TmdbItem {
  id: number
  media_type?: string
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  original_language?: string
  origin_country?: string[]
  genre_ids?: number[]
  genres?: { id: number; name: string }[]
  overview?: string
  poster_path?: string | null
  backdrop_path?: string | null
  vote_average?: number
  vote_count?: number
  popularity?: number
  release_date?: string
  first_air_date?: string
}

const isTmdbAnime = (m: TmdbItem) => {
  const ids = m.genre_ids ?? m.genres?.map((g) => g.id) ?? []
  return ids.includes(16) && (m.original_language === 'ja' || (m.origin_country ?? []).includes('JP'))
}

function fromTmdb(m: TmdbItem, type: 'tv' | 'movie'): Candidate {
  const anime = isTmdbAnime(m)
  const kind: Kind = type === 'movie' ? (anime ? 'anime-movie' : 'movie') : anime ? 'anime-series' : 'series'
  return {
    title: m.title ?? m.name ?? '',
    kind,
    year: year(m.release_date ?? m.first_air_date),
    genres: toGenres(m.genres?.map((g) => g.name) ?? (m.genre_ids ?? []).map((g) => GENRES[g]).filter(Boolean)),
    overview: clip(m.overview),
    poster: m.poster_path ? `${IMG}/w500${m.poster_path}` : null,
    backdrop: m.backdrop_path ? `${IMG}/w1280${m.backdrop_path}` : null,
    // A score from a handful of votes is noise.
    score: (m.vote_count ?? 0) >= 20 ? score10(m.vote_average) : null,
    tmdbId: m.id,
    tmdbType: type,
    tvmazeId: null,
    anilistId: null,
    malId: null,
    source: 'tmdb',
  }
}

interface TmdbTv extends TmdbItem {
  status?: string
  episode_run_time?: number[]
  seasons?: { season_number: number; episode_count: number }[]
  last_episode_to_air?: { season_number: number; episode_number: number; runtime?: number } | null
  next_episode_to_air?: { season_number: number; episode_number: number; air_date?: string; name?: string } | null
  external_ids?: { tvdb_id?: number | null; imdb_id?: string | null }
}
interface TmdbMovie extends TmdbItem {
  status?: string
  runtime?: number
}

async function tmdbTvDetails(id: number): Promise<Details | null> {
  const d = await tmdb<TmdbTv>(`/tv/${id}`, { append_to_response: 'external_ids' })
  if (!d) return null
  const last = d.last_episode_to_air
  const unreleased = !last && /planned|production|pilot/i.test(d.status ?? '')
  const seasons: Season[] = (d.seasons ?? [])
    .filter((s) => s.season_number > 0)
    .map((s) => {
      const season: Season = { number: s.season_number, watched: 0, total: s.episode_count || 0 }
      if (unreleased) season.aired = 0
      else if (last) {
        if (s.season_number > last.season_number) season.aired = 0
        else if (s.season_number === last.season_number && last.episode_number !== season.total) season.aired = last.episode_number
      }
      return season
    })
  const next = d.next_episode_to_air
  let nextEpisode: NextEpisode | null = next?.air_date
    ? { airingAt: unixDate(next.air_date), number: next.episode_number, season: next.season_number, name: next.name ?? null, dateOnly: true }
    : null
  let tvmazeId: number | null = null
  // TMDB only has the date; TVmaze knows the hour. Worth one lookup for the
  // handful of shows that actually have an episode coming.
  if (nextEpisode && d.external_ids?.tvdb_id) {
    try {
      const show = await getJSON<TvmazeShow>(
        `https://api.tvmaze.com/lookup/shows?thetvdb=${d.external_ids.tvdb_id}`,
        { retries: 0, timeoutMs: 4000 },
      )
      if (show?.id) {
        tvmazeId = show.id
        const full = await getJSON<TvmazeShow>(`https://api.tvmaze.com/shows/${show.id}?embed=nextepisode`, { retries: 0, timeoutMs: 4000 })
        const ne = full?._embedded?.nextepisode
        if (ne?.airstamp) {
          nextEpisode = { airingAt: Math.floor(Date.parse(ne.airstamp) / 1000), number: ne.number, season: ne.season, name: ne.name ?? null }
        }
      }
    } catch {
      /* the TMDB date is good enough */
    }
  }
  return {
    ...fromTmdb(d, 'tv'),
    tvmazeId,
    runtime: d.episode_run_time?.[0] || last?.runtime || null,
    seasons,
    nextEpisode,
    airStatus: d.status ?? null,
  }
}

async function tmdbMovieDetails(id: number): Promise<Details | null> {
  const d = await tmdb<TmdbMovie>(`/movie/${id}`)
  if (!d) return null
  const release = d.release_date ? unixDate(d.release_date) : 0
  return {
    ...fromTmdb(d, 'movie'),
    runtime: d.runtime || null,
    seasons: [],
    // An unreleased film shows up in the calendar on its release day.
    nextEpisode: release > Date.now() / 1000 ? { airingAt: release, number: 1, name: 'Release', dateOnly: true } : null,
    airStatus: d.status ?? null,
  }
}

// ── AniList ─────────────────────────────────────────────────────────────

const ANILIST = 'https://graphql.anilist.co'
const AL_FIELDS = `id idMal title { english romaji } synonyms format status episodes duration averageScore popularity genres
  description(asHtml: false) startDate { year } coverImage { extraLarge large } bannerImage
  nextAiringEpisode { episode airingAt }`

interface AlMedia {
  id: number
  idMal?: number | null
  title?: { english?: string | null; romaji?: string | null }
  synonyms?: string[]
  format?: string
  status?: string
  episodes?: number | null
  duration?: number | null
  averageScore?: number | null
  popularity?: number
  genres?: string[]
  description?: string | null
  startDate?: { year?: number | null }
  coverImage?: { extraLarge?: string | null; large?: string | null }
  bannerImage?: string | null
  nextAiringEpisode?: { episode: number; airingAt: number } | null
}

async function anilist<T>(query: string, variables: Record<string, unknown> = {}) {
  const res = await getJSON<{ data?: T }>(ANILIST, {
    init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) },
  })
  return res?.data ?? null
}

function fromAniList(m: AlMedia): Candidate {
  return {
    title: m.title?.english || m.title?.romaji || '',
    kind: m.format === 'MOVIE' ? 'anime-movie' : 'anime-series',
    year: m.startDate?.year ?? null,
    genres: toGenres(m.genres),
    overview: clip(m.description),
    poster: m.coverImage?.extraLarge || m.coverImage?.large || null,
    backdrop: m.bannerImage || null,
    score: score10(m.averageScore, 100),
    tmdbId: null,
    tmdbType: null,
    tvmazeId: null,
    anilistId: m.id,
    malId: m.idMal ?? null,
    source: 'anilist',
  }
}

function aniListDetails(m: AlMedia): Details {
  const releasing = m.status === 'RELEASING'
  const next = m.nextAiringEpisode
  const airedSoFar = next ? next.episode - 1 : null
  const total = m.episodes || 0
  const season: Season = { number: 1, watched: 0, total }
  if (releasing && airedSoFar !== null && airedSoFar !== total) season.aired = airedSoFar
  if (m.status === 'NOT_YET_RELEASED') season.aired = 0
  return {
    ...fromAniList(m),
    runtime: m.duration || null,
    seasons: m.format === 'MOVIE' ? [] : [season],
    nextEpisode: next ? { airingAt: next.airingAt, number: next.episode } : null,
    airStatus: m.status ? m.status.charAt(0) + m.status.slice(1).toLowerCase().replace(/_/g, ' ') : null,
  }
}

const aniListById = (id: number) =>
  anilist<{ Media: AlMedia | null }>(`query ($id: Int) { Media(id: $id, type: ANIME) { ${AL_FIELDS} } }`, { id }).then((d) => d?.Media ?? null)

async function aniListSearch(q: string, perPage = 6): Promise<AlMedia[]> {
  const data = await anilist<{ Page: { media: AlMedia[] } }>(
    `query ($q: String, $n: Int) { Page(perPage: $n) { media(search: $q, type: ANIME, sort: SEARCH_MATCH, isAdult: false) { ${AL_FIELDS} } } }`,
    { q, n: perPage },
  )
  return data?.Page.media ?? []
}

// ── TVmaze ──────────────────────────────────────────────────────────────

interface TvmazeEp {
  season: number
  number: number
  airstamp?: string
  name?: string
}
interface TvmazeShow {
  id: number
  name: string
  premiered?: string | null
  genres?: string[]
  summary?: string | null
  image?: { original?: string; medium?: string } | null
  rating?: { average?: number | null }
  status?: string
  averageRuntime?: number | null
  language?: string
  externals?: { thetvdb?: number | null; imdb?: string | null }
  _embedded?: { nextepisode?: TvmazeEp; previousepisode?: TvmazeEp; seasons?: { number: number; episodeOrder?: number | null }[] }
}

const secureUrl = (u?: string | null) => (u ? u.replace(/^http:/, 'https:') : null)

function fromTvmaze(s: TvmazeShow): Candidate {
  return {
    title: s.name,
    kind: s.language === 'Japanese' && (s.genres ?? []).includes('Anime') ? 'anime-series' : 'series',
    year: year(s.premiered),
    genres: toGenres(s.genres),
    overview: clip(s.summary),
    poster: secureUrl(s.image?.original || s.image?.medium),
    backdrop: null,
    score: score10(s.rating?.average),
    tmdbId: null,
    tmdbType: null,
    tvmazeId: s.id,
    anilistId: null,
    malId: null,
    source: 'tvmaze',
  }
}

async function tvmazeDetails(id: number): Promise<Details | null> {
  const s = await getJSON<TvmazeShow>(`https://api.tvmaze.com/shows/${id}?embed[]=seasons&embed[]=nextepisode&embed[]=previousepisode`)
  if (!s) return null
  const prev = s._embedded?.previousepisode
  const ne = s._embedded?.nextepisode
  const seasons: Season[] = (s._embedded?.seasons ?? [])
    .filter((x) => x.number > 0)
    .map((x) => {
      const season: Season = { number: x.number, watched: 0, total: x.episodeOrder || 0 }
      if (prev) {
        if (x.number > prev.season) season.aired = 0
        else if (x.number === prev.season && prev.number !== season.total) season.aired = prev.number
      } else season.aired = 0
      return season
    })
  return {
    ...fromTvmaze(s),
    runtime: s.averageRuntime || null,
    seasons,
    nextEpisode: ne?.airstamp ? { airingAt: Math.floor(Date.parse(ne.airstamp) / 1000), number: ne.number, season: ne.season, name: ne.name ?? null } : null,
    airStatus: s.status ?? null,
  }
}

// ── public API ──────────────────────────────────────────────────────────

/** Ids that identify a catalogue entry. */
export interface Ref {
  tmdbId?: number | null
  tmdbType?: 'tv' | 'movie' | null
  anilistId?: number | null
  tvmazeId?: number | null
  kind?: Kind
}

const relevance = (q: string, c: Candidate) => {
  const a = titleKey(q)
  const b = titleKey(c.title)
  if (a === b) return 3
  if (b.startsWith(a)) return 2
  if (b.includes(a) || a.includes(b)) return 1
  return 0
}

interface Found {
  results: Candidate[]
  /** A source failed, so something may be missing. */
  partial: boolean
  /** Results that carry the searched name as another title, such as "Shingeki no Kyojin". */
  otherName: Set<Candidate>
}

/** Search every source and merge duplicates (the same anime on TMDB and AniList). */
export const search = async (q: string): Promise<Candidate[]> => (await searchAll(q)).results

async function searchAll(q: string): Promise<Found> {
  return cached(`search:${q.toLowerCase()}`, 30 * 60_000, async (ctx) => {
    const [tm, al, tv] = await Promise.allSettled([
      hasTmdb()
        ? tmdb<{ results: TmdbItem[] }>('/search/multi', { query: q, include_adult: 'false' })
        : Promise.resolve(null),
      aniListSearch(q, 6),
      hasTmdb() ? Promise.resolve(null) : getJSON<{ show: TvmazeShow }[]>(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`),
    ])

    const out: Candidate[] = []
    const otherName = new Set<Candidate>()
    const called = (names: (string | null | undefined)[]) => names.some((n) => n && closeness(q, n) > 0)
    if (tm.status === 'fulfilled' && tm.value) {
      for (const m of tm.value.results ?? []) {
        if (m.media_type !== 'tv' && m.media_type !== 'movie') continue
        const c = fromTmdb(m, m.media_type)
        out.push(c)
        if (called([m.original_title, m.original_name])) otherName.add(c)
      }
    }
    if (tv.status === 'fulfilled' && tv.value) for (const r of tv.value.slice(0, 6)) out.push(fromTvmaze(r.show))

    if (al.status === 'fulfilled') {
      for (const m of al.value) {
        const c = fromAniList(m)
        const keys = new Set([m.title?.english, m.title?.romaji, ...(m.synonyms ?? [])].filter(Boolean).map((t) => titleKey(t!)))
        const twin = out.find(
          (o) => o.kind === c.kind && o.anilistId === null && keys.has(titleKey(o.title)) && (!o.year || !c.year || Math.abs(o.year - c.year) <= 1),
        )
        if (called([m.title?.english, m.title?.romaji, ...(m.synonyms ?? [])])) otherName.add(twin ?? c)
        if (twin) {
          // Same show: keep TMDB's seasons/backdrop, add AniList's id for air times.
          twin.anilistId = c.anilistId
          twin.malId = c.malId
          twin.score ??= c.score
          // TVmaze names anime in romaji; AniList's English title is what people search.
          if (twin.source !== 'tmdb') twin.title = c.title
          // TMDB artwork is the better poster; over TVmaze, AniList's cover wins.
          twin.poster = twin.source === 'tmdb' ? (twin.poster ?? c.poster) : (c.poster ?? twin.poster)
          twin.backdrop ??= c.backdrop
          if (!twin.genres.length) twin.genres = c.genres
          if (!twin.overview) twin.overview = c.overview
        } else out.push(c)
      }
    }

    if ([tm, al, tv].some((r) => r.status === 'rejected')) ctx.partial = true
    if (!out.length && [tm, al, tv].every((r) => r.status === 'rejected')) {
      throw new Error('Every catalogue is unreachable right now')
    }
    const results = out
      .map((c, i) => ({ c, i, r: relevance(q, c) }))
      .sort((a, b) => b.r - a.r || a.i - b.i)
      .map((x) => x.c)
      .slice(0, 14)
    return { results, partial: ctx.partial, otherName }
  })
}

/**
 * What a misspelled title probably meant, from Wikipedia's typo-tolerant title search. TMDB and AniList
 * match the letters they are given, so "incepton" finds nothing there.
 */
function meant(q: string): Promise<string | null> {
  return cached(`meant:${q.toLowerCase()}`, 24 * 60 * 60_000, async () => {
    const typed = withoutSeason(q)
    const url = `https://en.wikipedia.org/w/api.php?action=opensearch&profile=fuzzy&redirects=resolve&limit=6&format=json&search=${encodeURIComponent(typed)}`
    const res = await getJSON<[string, string[]]>(url, { timeoutMs: 2500, retries: 0, init: { headers: { 'User-Agent': 'title-spelling-lookup/1.0' } } })
    // Refused: throwing keeps that from being remembered as "no suggestion".
    if (!res) throw new Upstream('spelling lookup refused')
    const [name] = (res[1] ?? [])
      .map((n) => withoutSeason(n).replace(/\s*\([^)]*\)\s*$/, '').trim())
      .filter(Boolean)
      .sort((a, b) => closeness(typed, b) - closeness(typed, a))
    if (!name) return null
    // "avengrs" becomes "avengers", which finds them all, and not only the first film suggested.
    const better = corrected(typed, name) ?? name.split(': ')[0].trim()
    return titleKey(better) === titleKey(q) ? null : better
  })
}

/** The same work from two searches, one of them perhaps without its TMDB id. */
const sameEntry = (a: Candidate, b: Candidate) =>
  Boolean((a.tmdbId && a.tmdbId === b.tmdbId && a.tmdbType === b.tmdbType) || (a.anilistId && a.anilistId === b.anilistId) || (a.tvmazeId && a.tvmazeId === b.tvmazeId))

/**
 * `search` for someone typing: when nothing solid carries that name, it also looks for what they probably
 * meant. Kept apart from `search`, which matches imports and syncs and must not guess.
 * `complete` is false when a source or that second look failed, so the answer shouldn't be kept.
 */
export async function searchLoosely(q: string): Promise<{ results: Candidate[]; complete: boolean }> {
  const { results: found, partial, otherName } = await searchAll(q)
  // An obscure entry can carry the misspelling itself, so a name alone isn't solid: it needs artwork and votes.
  const solid = (c: Candidate) => Boolean(c.poster && c.score)
  if (q.length < 4 || found.some((c) => (relevance(q, c) >= 2 || closeness(q, c.title) > 0 || otherName.has(c)) && solid(c))) return { results: found, complete: !partial }

  const guess = async () => {
    const name = await meant(q)
    if (!name) return { extra: [], partial: false }
    const second = await searchAll(name)
    return { extra: second.results.filter((c) => relevance(name, c) >= 2 || closeness(name, c.title) > 0), partial: second.partial }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), 4000)
  })
  // Only a bonus: if it fails or is slow, the plain results still go out.
  const guessed = await Promise.race([guess().catch(() => null), late])
  clearTimeout(timer)

  const all: Candidate[] = []
  for (const c of [...found, ...(guessed?.extra ?? [])]) {
    const at = all.findIndex((x) => sameEntry(x, c))
    if (at < 0) all.push(c)
    else {
      // The entry with a TMDB id has the seasons and the backdrop; the other may know the AniList id.
      const [best, other] = !all[at].tmdbId && c.tmdbId ? [c, all[at]] : [all[at], c]
      all[at] = { ...best, anilistId: best.anilistId ?? other.anilistId, malId: best.malId ?? other.malId, poster: best.poster ?? other.poster, score: best.score ?? other.score }
    }
  }
  const rank = (c: Candidate) => (relevance(q, c) === 3 ? 2 : closeness(q, c.title) > 0 && solid(c) ? 1 : 0)
  const results = all
    .map((c, i) => ({ c, i, rank: rank(c), near: closeness(q, c.title) }))
    .sort((a, b) => b.rank - a.rank || b.near - a.near || a.i - b.i)
    .map((x) => x.c)
    .slice(0, 14)
  return { results, complete: !partial && guessed !== null && !guessed.partial }
}

/** Full details by id. Anime with both ids get TMDB's seasons and AniList's air time. */
export async function details(ref: Ref): Promise<Details | null> {
  const key = `details:${ref.tmdbType}:${ref.tmdbId}:${ref.anilistId}:${ref.tvmazeId}`
  return cached(key, 20 * 60_000, async (ctx) => {
    let d: Details | null = null
    if (ref.tmdbId && hasTmdb()) {
      const type = ref.tmdbType ?? (ref.kind === 'movie' || ref.kind === 'anime-movie' ? 'movie' : 'tv')
      d = type === 'movie' ? await tmdbMovieDetails(ref.tmdbId) : await tmdbTvDetails(ref.tmdbId)
    }
    if (ref.anilistId) {
      const m = await aniListById(ref.anilistId).catch(() => {
        ctx.partial = true
        return null
      })
      if (m) {
        const a = aniListDetails(m)
        if (!d) d = a
        else {
          d.anilistId = a.anilistId
          d.malId = a.malId
          // AniList has the exact minute an anime episode airs.
          if (a.nextEpisode) d.nextEpisode = a.nextEpisode
          d.poster ??= a.poster
          d.score ??= a.score
          // A long-runner that TMDB lumps into one season: AniList's count is fresher.
          if (d.seasons.length <= 1 && a.seasons[0] && (a.seasons[0].aired ?? a.seasons[0].total) > (d.seasons[0]?.aired ?? d.seasons[0]?.total ?? 0)) {
            d.seasons = a.seasons
          }
        }
      }
    }
    if (!d && ref.tvmazeId) d = await tvmazeDetails(ref.tvmazeId)
    return d && ctx.partial ? { ...d, partial: true } : d
  })
}

/**
 * Best match for a bare title (bulk import, AI picks, artwork repair). Returns
 * null rather than a wrong guess when nothing is a convincing match.
 */
export async function identify(title: string, hint: { kind?: Kind; year?: number | null } = {}): Promise<Candidate | null> {
  const results = await search(title)
  let best: Candidate | null = null
  let bestScore = 0
  for (const [i, c] of results.entries()) {
    let s = relevance(title, c) * 3
    if (!s) continue
    if (hint.year && c.year) s += c.year === hint.year ? 3 : Math.abs(c.year - hint.year) <= 1 ? 1 : -2
    if (hint.kind) {
      // Stored kinds are sometimes loose (v1 saved plenty of anime as 'series'), so a
      // mismatch costs points rather than ruling the candidate out.
      s += hint.kind.startsWith('anime') === c.kind.startsWith('anime') ? 2 : -2
      s += hint.kind.endsWith('movie') === c.kind.endsWith('movie') ? 2 : -3
    }
    if (c.poster) s += 1
    s -= i * 0.1 // the catalogue's own ranking breaks ties
    if (s > bestScore) {
      bestScore = s
      best = c
    }
  }
  return best
}

/** Details for a stored title: by its ids, or found by name if it has none. */
export async function detailsFor(t: Pick<Title, 'title' | 'kind' | 'year' | 'tmdbId' | 'tmdbType' | 'anilistId' | 'tvmazeId'>): Promise<Details | null> {
  let ref: Ref = t
  if (!t.tmdbId && !t.anilistId && !t.tvmazeId) {
    const match = await identify(t.title, { kind: t.kind, year: t.year })
    if (!match) return null
    ref = match
  }
  let d = await details(ref)
  // A movie or a series stored under the wrong kind still finds its other half.
  if (!d && t.tmdbId && t.tmdbType && hasTmdb()) d = await details({ ...ref, tmdbType: t.tmdbType === 'tv' ? 'movie' : 'tv' })
  // Its ids led nowhere (TMDB down or unconfigured, or a stale id): match by name.
  if (!d && ref === t) {
    const match = await identify(t.title, { kind: t.kind, year: t.year })
    if (match && (match.tmdbId !== t.tmdbId || match.anilistId !== t.anilistId || match.tvmazeId !== t.tvmazeId)) d = await details(match)
    // Found by name because AniList, its usual source, gave nothing.
    if (d && t.anilistId && !match?.anilistId) d = { ...d, partial: true }
  }
  return d
}

export async function similar(ref: Ref): Promise<Candidate[]> {
  return cached(`similar:${ref.tmdbType}:${ref.tmdbId}:${ref.anilistId}`, 60 * 60_000, async () => {
    const out: Candidate[] = []
    if (ref.tmdbId && hasTmdb()) {
      const type = ref.tmdbType ?? 'tv'
      const res = await tmdb<{ results: TmdbItem[] }>(`/${type}/${ref.tmdbId}/recommendations`).catch(() => null)
      for (const m of res?.results ?? []) out.push(fromTmdb(m, (m.media_type as 'tv' | 'movie') || type))
    }
    if (out.length < 6 && ref.anilistId) {
      const data = await anilist<{ Media: { recommendations: { nodes: { mediaRecommendation: AlMedia | null }[] } } | null }>(
        `query ($id: Int) { Media(id: $id) { recommendations(perPage: 12, sort: RATING_DESC) { nodes { mediaRecommendation { ${AL_FIELDS} } } } } }`,
        { id: ref.anilistId },
      ).catch(() => null)
      for (const n of data?.Media?.recommendations.nodes ?? []) if (n.mediaRecommendation) out.push(fromAniList(n.mediaRecommendation))
    }
    return out.filter((c) => c.title).slice(0, 16)
  })
}

export async function trending(): Promise<{ tmdb: Candidate[]; anime: Candidate[] }> {
  return cached('trending', 3 * 60 * 60_000, async () => {
    const [tm, al] = await Promise.allSettled([
      hasTmdb() ? tmdb<{ results: TmdbItem[] }>('/trending/all/week') : Promise.resolve(null),
      anilist<{ Page: { media: AlMedia[] } }>(
        `query { Page(perPage: 16) { media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { ${AL_FIELDS} } } }`,
      ),
    ])
    return {
      tmdb:
        tm.status === 'fulfilled' && tm.value
          ? tm.value.results.filter((m) => m.media_type === 'tv' || m.media_type === 'movie').map((m) => fromTmdb(m, m.media_type as 'tv' | 'movie'))
          : [],
      anime: al.status === 'fulfilled' && al.value ? al.value.Page.media.map(fromAniList) : [],
    }
  })
}
