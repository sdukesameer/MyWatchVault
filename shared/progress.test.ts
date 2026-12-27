import { describe, expect, it } from 'vitest'
import type { Title } from './types.ts'
import { toTags, toTitle, titlesFromBackup, toScore, toGenres } from './normalize.ts'
import { applyStatus, bumpEpisode, episodeLabel, episodeStrip, markAllWatched, mergeSeasons, nextUp, progress, sameWork, setWatched, titleKey, unwatchedAired, workIndex } from './progress.ts'

const NOW = '2026-12-18T10:00:00.000Z'

function show(over: Partial<Title> = {}): Title {
  return toTitle({ title: 'Test Show', kind: 'series', status: 'watching', ...over }, NOW)!
}

describe('nextUp / bumpEpisode', () => {
  it('advances within a season, then into the next one', () => {
    let t = show({ seasons: [{ number: 1, watched: 1, total: 2 }, { number: 2, watched: 0, total: 3 }] })
    expect(nextUp(t)).toEqual({ season: 1, episode: 2, seasonCount: 2 })
    t = { ...t, ...bumpEpisode(t, NOW)! }
    expect(t.seasons[0].watched).toBe(2)
    expect(nextUp(t)).toEqual({ season: 2, episode: 1, seasonCount: 2 })
  })

  it('completes an ended show on its last episode', () => {
    const t = show({ airStatus: 'Ended', seasons: [{ number: 1, watched: 11, total: 12 }] })
    const patch = bumpEpisode(t, NOW)!
    expect(patch.status).toBe('completed')
    expect(patch.completedAt).toBe(NOW)
  })

  it('keeps an airing show as watching when caught up', () => {
    const t = show({ airStatus: 'Returning Series', seasons: [{ number: 1, watched: 7, total: 8 }] })
    expect(bumpEpisode(t, NOW)!.status).toBe('watching')
  })

  it('stops at episodes that have not aired yet', () => {
    const t = show({ seasons: [{ number: 1, watched: 5, total: 12, aired: 5 }] })
    expect(nextUp(t)).toBeNull()
    expect(bumpEpisode(t, NOW)).toBeNull()
  })

  it('always offers one more when the count is unknown', () => {
    const t = show({ seasons: [{ number: 1, watched: 3, total: 0 }] })
    expect(nextUp(t)?.episode).toBe(4)
  })

  it('moves a planned show to watching on its first episode', () => {
    const t = show({ status: 'plan-to-watch', seasons: [{ number: 1, watched: 0, total: 10 }] })
    expect(bumpEpisode(t, NOW)!.status).toBe('watching')
  })

  it('leaves on-hold alone', () => {
    const t = show({ status: 'on-hold', seasons: [{ number: 1, watched: 2, total: 10 }] })
    expect(bumpEpisode(t, NOW)!.status).toBe('on-hold')
  })
})

describe('setWatched', () => {
  it('fills earlier seasons when marking into a later one', () => {
    const t = show({ seasons: [{ number: 1, watched: 0, total: 10 }, { number: 2, watched: 0, total: 8 }] })
    const p = setWatched(t, 2, 3, NOW)
    expect(p.seasons!.map((s) => s.watched)).toEqual([10, 3])
  })

  it('clamps to the season length', () => {
    const t = show({ seasons: [{ number: 1, watched: 0, total: 10 }] })
    expect(setWatched(t, 1, 50, NOW).seasons![0].watched).toBe(10)
  })
})

describe('applyStatus / markAllWatched', () => {
  it('completing a series fills every aired episode', () => {
    const t = show({ seasons: [{ number: 1, watched: 2, total: 10 }, { number: 2, watched: 0, total: 10, aired: 4 }] })
    const p = applyStatus(t, 'completed', NOW)
    expect(p.status).toBe('completed')
    expect(p.seasons!.map((s) => s.watched)).toEqual([10, 4])
  })

  it('completing a movie needs no seasons', () => {
    const m = toTitle({ title: 'Film', kind: 'movie' }, NOW)!
    expect(markAllWatched(m, NOW)).toMatchObject({ status: 'completed', completedAt: NOW })
  })
})

describe('mergeSeasons', () => {
  it('keeps watched counts and reports newly aired episodes', () => {
    const { seasons, gainedEpisodes } = mergeSeasons(
      [{ number: 1, watched: 10, total: 10 }],
      [
        { number: 1, watched: 0, total: 10 },
        { number: 2, watched: 0, total: 8, aired: 2 },
      ],
    )
    expect(seasons).toEqual([
      { number: 1, watched: 10, total: 10 },
      { number: 2, watched: 0, total: 8, aired: 2 },
    ])
    expect(gainedEpisodes).toBe(2)
    expect(unwatchedAired({ seasons })).toBe(2)
  })

  it('keeps a manually tracked season the catalogue does not list', () => {
    const { seasons } = mergeSeasons([{ number: 9, watched: 3, total: 0 }], [{ number: 1, watched: 0, total: 5 }])
    expect(seasons.map((s) => s.number)).toEqual([1, 9])
  })

  it('does not count a full-season listing as new for a season already tracked', () => {
    expect(mergeSeasons([{ number: 1, watched: 3, total: 12 }], [{ number: 1, watched: 0, total: 12 }]).gainedEpisodes).toBe(0)
  })
})

describe('progress', () => {
  it('is 0..1 for series and binary for films', () => {
    expect(progress(show({ seasons: [{ number: 1, watched: 5, total: 10 }] }))).toBe(0.5)
    expect(progress(toTitle({ title: 'F', kind: 'movie', status: 'completed' }, NOW)!)).toBe(1)
  })
})

describe('episodeStrip', () => {
  const strip = (seasons: Title['seasons'], max = 40) =>
    episodeStrip({ kind: 'series', seasons }, max)?.map((x) => x[0]).join('') ?? null

  it('marks watched, aired and unaired episodes across seasons, in season order', () => {
    expect(strip([{ number: 2, watched: 1, total: 4, aired: 2 }, { number: 1, watched: 2, total: 2 }])).toBe('wwwauu')
  })
  it('counts an episode marked before it aired as watched', () => {
    expect(strip([{ number: 1, watched: 3, total: 4, aired: 1 }])).toBe('wwwu')
  })
  it('never draws past the season length', () => {
    expect(strip([{ number: 1, watched: 9, total: 3, aired: 9 }])).toBe('www')
  })
  it('is null when the length is unknown, even if some episodes aired', () => {
    expect(strip([{ number: 1, watched: 2, total: 0 }])).toBeNull()
    expect(strip([{ number: 1, watched: 2, total: 8 }, { number: 2, watched: 0, total: 0, aired: 3 }])).toBeNull()
    expect(strip([])).toBeNull()
  })
  it('is null for films and above the limit', () => {
    expect(episodeStrip({ kind: 'movie', seasons: [{ number: 1, watched: 0, total: 1 }] }, 40)).toBeNull()
    expect(strip([{ number: 1, watched: 0, total: 5 }], 5)).toBe('aaaaa')
    expect(strip([{ number: 1, watched: 0, total: 6 }], 5)).toBeNull()
  })
})

describe('normalize (v1 data)', () => {
  it('maps a v1 vault item', () => {
    const t = toTitle(
      {
        id: 'msw9f9e1pdp0wx6p9l',
        title: 'Mob Psycho 100',
        year: 2016,
        category: 'series',
        genre: 'Comedy, Action, Anime, Horror',
        status: 'plan-to-watch',
        seasons: [{ number: 1, watched: 0, total: 12 }],
        globalRating: '7.6 ★',
        jikanId: null,
        tvmazeId: 18260,
        tmdbId: 65942,
        poster: 'javascript:alert(1)',
      },
      NOW,
    )!
    expect(t.kind).toBe('series')
    expect(t.genres).toEqual(['Comedy', 'Action', 'Horror'])
    expect(t.score).toBe(7.6)
    expect(t.tmdbType).toBe('tv')
    expect(t.poster).toBeNull()
    expect(t.id).toBe('msw9f9e1pdp0wx6p9l')
  })

  it('reads v1 and v2 backups', () => {
    expect(titlesFromBackup({ library: [{ title: 'A', category: 'anime' }] }, NOW)[0].kind).toBe('anime-series')
    expect(titlesFromBackup({ titles: [{ title: 'B', kind: 'movie' }] }, NOW)[0].kind).toBe('movie')
    expect(() => titlesFromBackup({ nope: 1 }, NOW)).toThrow()
  })

  it('parses scores and genres defensively', () => {
    expect(toScore('84')).toBe(8.4)
    expect(toScore('n/a')).toBeNull()
    expect(toGenres('Drama, drama, Movie, , Thriller')).toEqual(['Drama', 'Thriller'])
  })

  it('titleKey ignores case, accents and punctuation', () => {
    expect(titleKey('Pokémon: The Movie!')).toBe(titleKey('pokemon the movie'))
  })

  it('titleKey tells titles in other scripts apart', () => {
    expect(titleKey('鬼滅の刃')).not.toBe(titleKey('呪術廻戦'))
    expect(titleKey('पंचायत')).not.toBe(titleKey('मिर्ज़ापुर'))
    expect(titleKey('鬼滅の刃！')).toBe(titleKey('鬼滅の刃'))
  })

  it('caps a mistyped episode count', () => {
    const t = toTitle({ title: 'A', kind: 'series', seasons: [{ number: 1, watched: 0, total: 999_999_999 }] }, NOW)
    expect(t?.seasons[0].total).toBe(10_000)
  })
})

describe('episodeLabel', () => {
  it('names single-season shows by episode only', () => {
    expect(episodeLabel({ season: 1, episode: 3, seasonCount: 1 })).toBe('Episode 3')
  })
  it('prefixes the season for multi-season shows', () => {
    expect(episodeLabel({ season: 2, episode: 5, seasonCount: 3 })).toBe('S2 · E5')
  })
  it('shows a year-numbered season as the year', () => {
    expect(episodeLabel({ season: 2004, episode: 1, seasonCount: 20 })).toBe('2004 · E1')
  })
})

describe('sameWork', () => {
  const work = (over: Partial<Title>) => show({ title: 'One Piece', year: 1999, ...over })

  it('tells remakes with the same name apart', () => {
    expect(sameWork(work({ kind: 'anime-series' }), work({ year: 2023 }))).toBe(false)
    expect(sameWork(work({ title: 'The Office', year: 2001 }), work({ title: 'The Office', year: 2005 }))).toBe(false)
    expect(sameWork(work({ tmdbId: 1, tmdbType: 'tv' }), work({ tmdbId: 2, tmdbType: 'tv' }))).toBe(false)
    expect(sameWork(work({}), work({ kind: 'movie' }))).toBe(false)
  })

  it('matches by id, or by name when the ids cannot be compared', () => {
    expect(sameWork(work({ tmdbId: 1, tmdbType: 'tv' }), work({ title: 'Wan Pīsu', tmdbId: 1, tmdbType: 'tv' }))).toBe(true)
    expect(sameWork(work({ anilistId: 21, kind: 'anime-series' }), work({ title: 'ONE PIECE', tmdbId: 1, tmdbType: 'tv' }))).toBe(true)
    expect(sameWork(work({}), work({ year: null }))).toBe(true)
  })
})

describe('workIndex', () => {
  const uk = show({ title: 'The Office', year: 2001, tmdbId: 1, tmdbType: 'tv' })
  const us = show({ title: 'The Office', year: 2005, tmdbId: 2, tmdbType: 'tv' })

  it('finds the right one of two with the same name', () => {
    const vault = workIndex([uk])
    expect(vault.find(us)).toBeUndefined()
    vault.add(us)
    expect(vault.find(us)).toBe(us)
    expect(vault.find(show({ title: 'the office', year: 2005 }))).toBe(us)
  })
})

describe('toTags', () => {
  it('keeps every script, and the spelling tags already have', () => {
    expect(toTags(['アニメ', 'Must Watch', '#sci-fi', '!!'])).toEqual(['アニメ', 'mustwatch', 'sci-fi'])
  })
})
