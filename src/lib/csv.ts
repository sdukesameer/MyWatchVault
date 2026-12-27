import type { Kind, Status, Title } from '@shared/types'
import { toKind, toStatus, toYear } from '@shared/normalize'

/** RFC 4180-ish CSV parser: quoted fields, escaped quotes, CRLF. */
export function parseCSV(text: string, separator = ','): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === separator) {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(field)
      if (row.some((c) => c.trim())) rows.push(row)
      row = []
      field = ''
    } else field += ch
  }
  row.push(field)
  if (row.some((c) => c.trim())) rows.push(row)
  return rows
}

export interface ImportRow {
  title: string
  year: number | null
  kind?: Kind
  status?: Status
  rating?: number
}

const TITLE_HEADER = /^(title|name|series_title|anime_title|primary ?title|movie|show)$/
const headersOf = (rows: string[][]) => (rows[0] ?? []).map((h) => h.trim().toLowerCase())

const find = (headers: string[], ...names: RegExp[]) => headers.findIndex((h) => names.some((n) => n.test(h)))

const DATA = /^(\d|watch|complet|plan|drop|on.?hold|movie|film|tv|series|anime)/i

/**
 * For a file whose header isn't recognised. Titles never hold a tab but can hold a semicolon, so that
 * one counts only when it splits every line alike and half of them carry a year, rating, status or type.
 */
function guessSeparator(text: string): string {
  if (text.includes('\t')) return '\t'
  const rows = parseCSV(text, ';')
  const alike = rows.every((r) => r.length > 1 && r.length === rows[0].length)
  return alike && rows.filter((r) => r.slice(1).some((c) => DATA.test(c.trim()))).length * 2 >= rows.length ? ';' : ','
}

/**
 * Turns a CSV from MyAnimeList, Letterboxd, IMDb, Trakt or WatchVault into rows,
 * by recognising the usual column names. A file with no header is read as a
 * single column of titles.
 */
export function rowsFromCSV(text: string): ImportRow[] {
  // The separator is the one that reveals a title column. Splitting on all of them cut "Steins;Gate" in half.
  const rows = [',', '\t', ';'].map((s) => parseCSV(text, s)).find((r) => headersOf(r).some((h) => TITLE_HEADER.test(h))) ?? parseCSV(text, guessSeparator(text))
  if (!rows.length) return []
  const headers = headersOf(rows)
  const iTitle = find(headers, TITLE_HEADER)
  if (iTitle < 0) return rows.map((r) => ({ title: r[0]?.trim() ?? '', year: null })).filter((r) => r.title)
  const iYear = find(headers, /^(year|release ?year|startyear)$/, /release ?date/)
  const iType = find(headers, /^(type|kind|category|title ?type|series_type|media ?type)$/)
  const iStatus = find(headers, /^(status|my_status|watch ?status|list)$/)
  const iRating = find(headers, /^(rating|my_score|your ?rating|score|my rating)$/)
  // One scale for the whole file: 10-point (MAL, IMDb) if any rating is over 5, else 5 stars (Letterboxd).
  const outOfTen = iRating >= 0 && rows.slice(1).some((r) => parseFloat(r[iRating]) > 5)
  return rows.slice(1).flatMap((r) => {
    const title = r[iTitle]?.trim()
    if (!title) return []
    const ratingRaw = iRating >= 0 ? parseFloat(r[iRating]) : NaN
    const rating = Number.isFinite(ratingRaw) && ratingRaw > 0 ? Math.max(1, Math.min(5, Math.round(outOfTen ? ratingRaw / 2 : ratingRaw))) : undefined
    const type = iType >= 0 ? r[iType]?.toLowerCase() ?? '' : ''
    let kind: Kind | undefined
    if (type) kind = /tv|series|episode/.test(type) && !/movie/.test(type) ? (/anime|ova|ona/.test(type) ? 'anime-series' : 'series') : toKind(type)
    if (/^(tv|ova|ona|special)$/.test(type) && headers.some((h) => h.startsWith('series_') || h.includes('anime'))) kind = 'anime-series'
    if (type === 'movie' && headers.some((h) => h.startsWith('series_') || h.includes('anime'))) kind = 'anime-movie'
    return [{ title, year: iYear >= 0 ? toYear(r[iYear]) : null, kind, status: iStatus >= 0 && r[iStatus] ? toStatus(r[iStatus]) : undefined, rating }]
  })
}

export function rowsFromList(text: string): ImportRow[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .map((l) => {
      // "Inception (2010)" → title + year
      const m = l.match(/^(.*?)\s*[([](\d{4})[)\]]\s*$/)
      return m ? { title: m[1].trim(), year: Number(m[2]) } : { title: l, year: null }
    })
}

const esc = (v: unknown) => {
  const s = String(v ?? '')
  return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCSV(titles: Title[]): string {
  const head = ['title', 'year', 'type', 'status', 'rating', 'score', 'episodes_watched', 'episodes_total', 'genres', 'tags', 'notes', 'added', 'completed', 'tmdb_id', 'anilist_id']
  const lines = titles.map((t) =>
    [
      t.title, t.year, t.kind, t.status, t.rating || '', t.score ?? '',
      t.seasons.reduce((n, s) => n + s.watched, 0), t.seasons.reduce((n, s) => n + s.total, 0),
      t.genres.join('; '), t.tags.join('; '), t.notes, t.addedAt.slice(0, 10), t.completedAt?.slice(0, 10) ?? '', t.tmdbId ?? '', t.anilistId ?? '',
    ].map(esc).join(','),
  )
  return [head.join(','), ...lines].join('\n')
}
