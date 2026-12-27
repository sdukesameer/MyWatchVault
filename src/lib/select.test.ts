import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Title } from '@shared/types'
import { toTitle } from '@shared/normalize'
import { computeStats, filterLibrary, type LibraryFilter } from './select'

const NOW = '2026-12-18T10:00:00.000Z'
const title = (over: Partial<Title>) => toTitle({ title: 'X', kind: 'movie', status: 'completed', ...over }, NOW)!
const search = (q: string): LibraryFilter => ({ q, kind: 'all', status: 'all', genre: '', minRating: 0, sort: 'title' })

describe('library search', () => {
  const vault = [title({ title: 'Pokémon' }), title({ title: 'Dark' }), title({ title: '進撃の巨人' }), title({ title: 'The Mandalorian' }), title({ title: 'Mother' }), title({ title: 'Spider-Man' })]
  const found = (q: string) => filterLibrary(vault, search(q)).map((t) => t.title)

  it('ignores accents', () => {
    expect(found('pokemon')).toEqual(['Pokémon'])
    expect(found('pokémon')).toEqual(['Pokémon'])
  })
  it('works in other scripts, and finds nothing for bare punctuation', () => {
    expect(found('巨人')).toEqual(['進撃の巨人'])
    expect(found('??')).toEqual([])
  })
  it('does not match across words, or "&" as "and"', () => {
    expect(found('the r')).toEqual([])
    expect(found('&')).toEqual([])
    expect(found('spider man')).toEqual(['Spider-Man'])
  })
})

describe('completions per month', () => {
  afterEach(() => void vi.unstubAllEnvs())
  it('counts by the local date', () => {
    vi.stubEnv('TZ', 'Asia/Kolkata')
    // 20:00 UTC on 30 November is already 1 December in India.
    const stats = computeStats([title({ completedAt: '2026-11-30T20:00:00.000Z' })], new Date('2026-12-18T10:00:00.000Z'))
    expect(stats.months.at(-1)!.count).toBe(1)
    expect(stats.months.at(-2)!.count).toBe(0)
  })
})
