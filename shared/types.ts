/**
 * Types shared by the browser and the functions. Nothing here may import from
 * either side, so both bundles can include it.
 */

export type Kind = 'anime-series' | 'anime-movie' | 'series' | 'movie'
export const KINDS: Kind[] = ['anime-series', 'series', 'movie', 'anime-movie']

export type Status = 'watching' | 'plan-to-watch' | 'completed' | 'on-hold' | 'dropped'
export const STATUSES: Status[] = ['watching', 'plan-to-watch', 'completed', 'on-hold', 'dropped']

export interface Season {
  number: number
  watched: number
  /** 0 when the episode count is not known yet. */
  total: number
  /**
   * Episodes already released, when it differs from `total` (a season still
   * airing). Absent means every episode in `total` is out.
   */
  aired?: number
}

export interface NextEpisode {
  /** Unix seconds. */
  airingAt: number
  number: number
  season?: number | null
  name?: string | null
  /** Only the day is known (TMDB dates, film releases); the clock time is a placeholder. */
  dateOnly?: boolean
}

/** One device's notification settings. */
export interface PushPrefs {
  /** Minutes before an episode airs to send an alert; null turns alerts off. */
  lead: number | null
  /** Local "HH:MM" for a summary of the day's episodes; null turns it off. */
  digest: string | null
  /** The device's IANA timezone, so the summary arrives at local time. */
  tz: string
}

export interface Title {
  id: string
  title: string
  kind: Kind
  status: Status
  year: number | null
  genres: string[]
  overview: string
  /** Full https URLs, stored so every device shows the same artwork immediately. */
  poster: string | null
  backdrop: string | null
  tmdbId: number | null
  /** 'tv' or 'movie' — TMDB ids are only unique within one of those. */
  tmdbType: 'tv' | 'movie' | null
  tvmazeId: number | null
  anilistId: number | null
  malId: number | null
  /** Your own rating, 0 = unrated, otherwise 1–5. */
  rating: number
  /** Public score on a 10-point scale. */
  score: number | null
  /** Minutes per episode, or the film's length. */
  runtime: number | null
  seasons: Season[]
  tags: string[]
  notes: string
  nextEpisode: NextEpisode | null
  /** Upstream status as reported by the catalogue: 'Returning Series', 'Ended', 'Releasing'… */
  airStatus: string | null
  /** The catalogue has episodes you have not watched yet and did not have last time. */
  hasNew: boolean
  rewatchCount: number
  addedAt: string
  updatedAt: string
  completedAt: string | null
  syncedAt: string | null
}

/** What a catalogue search or recommendation returns: a title you could add. */
export interface Candidate {
  title: string
  kind: Kind
  year: number | null
  genres: string[]
  overview: string
  poster: string | null
  backdrop: string | null
  score: number | null
  tmdbId: number | null
  tmdbType: 'tv' | 'movie' | null
  tvmazeId: number | null
  anilistId: number | null
  malId: number | null
  /** Set on AI recommendations: why it fits your taste. */
  reason?: string
  source: 'tmdb' | 'anilist' | 'tvmaze' | 'ai'
}

/** Full details for a candidate or a title, with seasons resolved. */
export interface Details extends Candidate {
  runtime: number | null
  seasons: Season[]
  nextEpisode: NextEpisode | null
  airStatus: string | null
  /** AniList didn't answer, so exact air times and its fresher episode counts are missing. */
  partial?: boolean
}

export type TitlePatch = Partial<
  Pick<
    Title,
    | 'title'
    | 'kind'
    | 'status'
    | 'year'
    | 'genres'
    | 'overview'
    | 'poster'
    | 'backdrop'
    | 'rating'
    | 'seasons'
    | 'tags'
    | 'notes'
    | 'hasNew'
    | 'rewatchCount'
    | 'runtime'
    | 'completedAt'
  >
>

export interface Session {
  editor: boolean
  /** Whether a passcode is configured at all. */
  canLogin: boolean
}

export interface SyncReport {
  checked: number
  updated: number
  newContent: string[]
  remaining: number
  /** Lookups that failed. They stay first in line, so a run over the whole vault skips past them. */
  failed: number
  /** Checking the whole vault: send this back with the next call to carry on with the same run. */
  before?: string
}

export interface AiPick extends Candidate {
  resolved: boolean
}

export interface DiscoverState {
  picks: AiPick[]
  generatedAt: string | null
  provider: string | null
  focus: string
  remaining?: number
}

export interface SyncStatus {
  lastSync: string | null
  recentNew: string[]
  stale: number
}

export interface ApiError {
  error: string
  detail?: string
}
