/**
 * Turns untrusted input (old backups, the v1 cloud vault, CSV rows, request
 * bodies) into well-formed values. Everything that enters the database passes
 * through here, so a bad row can never break rendering later.
 */
import type { Kind, NextEpisode, Season, Status, Title } from './types.ts'
import { KINDS, STATUSES } from './types.ts'

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '')

export const posInt = (v: unknown): number | null => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n > 0 ? n : null
}

export function toKind(v: unknown): Kind {
  const s = str(v).toLowerCase()
  if ((KINDS as string[]).includes(s)) return s as Kind
  if (s === 'anime' || s === 'tv anime') return 'anime-series'
  if (s.includes('anime') && s.includes('movie')) return 'anime-movie'
  if (s.includes('movie') || s === 'film') return 'movie'
  return 'series'
}

export function toStatus(v: unknown): Status {
  const s = str(v)
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
  if ((STATUSES as string[]).includes(s)) return s as Status
  if (s === 'plan' || s === 'planned' || s === 'plantowatch' || s === 'want-to-watch' || s === 'watchlist') return 'plan-to-watch'
  if (s === 'finished' || s === 'done' || s === 'watched') return 'completed'
  if (s === 'paused' || s === 'hold') return 'on-hold'
  if (s === 'current' || s === 'in-progress') return 'watching'
  return 'plan-to-watch'
}

export function toGenres(v: unknown): string[] {
  const list = Array.isArray(v) ? v : str(v, 1000).split(',')
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const g = str(raw, 40)
    // Several sources put the media type in the genre column.
    if (!g || /^(anime|series|movies?|tv( show| series)?|web series|film|ova|ona|special|unknown|n\/a)$/i.test(g)) continue
    const key = g.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(g)
  }
  return out.slice(0, 8)
}

export function toTags(v: unknown): string[] {
  const list = Array.isArray(v) ? v : str(v, 1000).split(',')
  // Letters of any script count: an a-z filter silently threw away tags like "アニメ".
  const clean = (t: unknown) => str(t, 30).toLowerCase().replace(/[^\p{L}\p{M}\p{N}-]/gu, '')
  return [...new Set(list.map(clean).filter(Boolean))].slice(0, 20)
}

/** The title page draws a button per episode, so a mistyped count must not be able to freeze it. */
export const MAX_EPISODES = 10_000
const episodes = (v: unknown) => Math.min(posInt(v) ?? 0, MAX_EPISODES)

export function toSeasons(v: unknown): Season[] {
  if (!Array.isArray(v)) return []
  const byNumber = new Map<number, Season>()
  for (const raw of v.slice(0, 200)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const number = posInt(r.number)
    if (!number || byNumber.has(number)) continue
    const total = episodes(r.total)
    const watchedRaw = episodes(r.watched)
    const season: Season = { number, total, watched: total ? Math.min(watchedRaw, total) : watchedRaw }
    const aired = Number(r.aired)
    if (Number.isFinite(aired) && aired >= 0 && aired !== total) season.aired = Math.min(Math.floor(aired), MAX_EPISODES)
    byNumber.set(number, season)
  }
  return [...byNumber.values()].sort((a, b) => a.number - b.number)
}

export function toNextEpisode(v: unknown): NextEpisode | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const airingAt = posInt(r.airingAt)
  const number = posInt(r.number)
  if (!airingAt || !number) return null
  return { airingAt, number, season: posInt(r.season), name: str(r.name, 200) || null, ...(r.dateOnly === true ? { dateOnly: true } : {}) }
}

/** "8.4 ★", 8.4, "84" (out of 100) → 8.4 */
export function toScore(v: unknown): number | null {
  const n = parseFloat(String(v ?? ''))
  if (!Number.isFinite(n) || n <= 0) return null
  const ten = n > 10 ? n / 10 : n
  return Math.round(ten * 10) / 10
}

export function toYear(v: unknown): number | null {
  const n = posInt(String(v ?? '').slice(0, 4))
  return n && n > 1880 && n < 2100 ? n : null
}

const httpsUrl = (v: unknown) => {
  const s = str(v, 1000)
  return /^https:\/\/[^\s"'<>]+$/.test(s) ? s : null
}

const iso = (v: unknown): string | null => {
  const s = str(v, 40)
  if (!s) return null
  const t = Date.parse(s)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

export const newId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 10)

/**
 * Accepts a title in the v2 shape or the v1 shape (category / genre string /
 * globalRating "8.1 ★" / jikanId) and returns a clean v2 Title.
 */
export function toTitle(raw: unknown, now: string): Title | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const title = str(r.title, 300)
  if (!title) return null
  const kind = toKind(r.kind ?? r.category)
  const seasons = toSeasons(r.seasons)
  const tmdbId = posInt(r.tmdbId)
  const tmdbTypeRaw = str(r.tmdbType)
  const tmdbType = tmdbTypeRaw === 'tv' || tmdbTypeRaw === 'movie' ? tmdbTypeRaw : tmdbId ? (kind === 'movie' || kind === 'anime-movie' ? 'movie' : 'tv') : null
  const rating = posInt(r.rating)
  return {
    id: str(r.id, 64).replace(/[^a-zA-Z0-9_-]/g, '') || newId(),
    title,
    kind,
    status: toStatus(r.status),
    year: toYear(r.year),
    genres: toGenres(r.genres ?? r.genre),
    overview: str(r.overview ?? r.description, 2000),
    poster: httpsUrl(r.poster),
    backdrop: httpsUrl(r.backdrop),
    tmdbId,
    tmdbType,
    tvmazeId: posInt(r.tvmazeId),
    anilistId: posInt(r.anilistId),
    malId: posInt(r.malId ?? r.jikanId),
    rating: rating && rating <= 5 ? rating : 0,
    score: toScore(r.score ?? r.globalRating),
    runtime: posInt(r.runtime),
    seasons: (kind === 'series' || kind === 'anime-series') && !seasons.length ? [{ number: 1, watched: 0, total: 0 }] : seasons,
    tags: toTags(r.tags),
    notes: str(r.notes, 5000),
    nextEpisode: toNextEpisode(r.nextEpisode),
    airStatus: str(r.airStatus, 60) || null,
    hasNew: Boolean(r.hasNew),
    rewatchCount: posInt(r.rewatchCount) ?? 0,
    addedAt: iso(r.addedAt) ?? now,
    updatedAt: iso(r.updatedAt) ?? iso(r.addedAt) ?? now,
    completedAt: iso(r.completedAt),
    syncedAt: iso(r.syncedAt),
  }
}

/** Accepts a v1 backup ({ library: [...] }), a v2 export ({ titles: [...] }) or a bare array. */
export function titlesFromBackup(data: unknown, now: string): Title[] {
  const obj = data as Record<string, unknown> | null
  const list = Array.isArray(data) ? data : Array.isArray(obj?.titles) ? obj.titles : Array.isArray(obj?.library) ? obj.library : null
  if (!list) throw new Error('No titles found in that file')
  return list.map((r) => toTitle(r, now)).filter((t): t is Title => t !== null)
}
