import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const film = (id: number, title: string) => ({ id, media_type: 'movie', title, release_date: '2010-07-15', poster_path: '/p.jpg', vote_average: 8.4, vote_count: 9000, genre_ids: [] })
let asked: string[] = []
let wiki: () => Response
let films: ReturnType<typeof film>[] = []
let anime: unknown[] = []
let tmdbDown: (query: string) => boolean

beforeEach(() => {
  asked = []
  films = []
  anime = []
  tmdbDown = () => false
  wiki = () => Response.json(['', ['Inception (film)', 'Inception']])
  vi.resetModules()
  vi.stubEnv('TMDB_API_KEY', 'test')
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    asked.push(url.host)
    if (url.host === 'en.wikipedia.org') return wiki()
    if (url.host === 'graphql.anilist.co') return Response.json({ data: { Page: { media: anime } } })
    if (tmdbDown(url.searchParams.get('query') ?? '')) return new Response('slow down', { status: 429 })
    return Response.json({ results: url.searchParams.get('query')?.toLowerCase() === 'inception' ? [film(1, 'Inception')] : films })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('searching the catalogue with a typo', () => {
  it('finds what was meant', async () => {
    const { searchLoosely } = await import('./catalog.ts')
    expect((await searchLoosely('incepton')).results.map((c) => c.title)).toEqual(['Inception'])
  })

  it('looks further when a popular short title is only part of what was typed', async () => {
    films = [film(7, 'Incept')]
    wiki = () => Response.json(['', ['Inception']])
    const { searchLoosely } = await import('./catalog.ts')
    expect((await searchLoosely('incepton dreem')).results.map((c) => c.title)).toContain('Inception')
  })

  it('tries again after the spelling lookup was refused', async () => {
    wiki = () => new Response('no', { status: 403 })
    const { searchLoosely } = await import('./catalog.ts')
    expect((await searchLoosely('incepton')).complete).toBe(false)
    wiki = () => Response.json(['', ['Inception']])
    expect((await searchLoosely('incepton')).results).toHaveLength(1)
  })

  it('does not call an answer complete when TMDB failed in the second search', async () => {
    tmdbDown = (query) => query.toLowerCase() === 'inception'
    const { searchLoosely } = await import('./catalog.ts')
    expect(await searchLoosely('incepton')).toEqual({ results: [], complete: false })
  })

  it('knows a show by its other names, without a second look', async () => {
    anime = [{ id: 5, title: { english: 'Attack on Titan', romaji: 'Shingeki no Kyojin' }, format: 'TV', averageScore: 84, coverImage: { large: 'https://img.example/a.jpg' } }]
    const { searchLoosely } = await import('./catalog.ts')
    expect((await searchLoosely('shingeki no kyojin')).results[0].title).toBe('Attack on Titan')
    expect(asked).not.toContain('en.wikipedia.org')
  })

  it('puts the exact name first, even with no votes yet', async () => {
    films = [film(4, 'Toy Storm'), { ...film(5, 'Toy Story'), vote_average: 0, vote_count: 0 }]
    const { searchLoosely } = await import('./catalog.ts')
    expect((await searchLoosely('toy story')).results[0].title).toBe('Toy Story')
  })

  it('asks nobody else when the name is right', async () => {
    const { searchLoosely } = await import('./catalog.ts')
    expect((await searchLoosely('inception')).results).toHaveLength(1)
    expect(asked).not.toContain('en.wikipedia.org')
  })

  it('still answers when the spelling lookup fails', async () => {
    wiki = () => new Response('no', { status: 500 })
    const { searchLoosely } = await import('./catalog.ts')
    expect(await searchLoosely('incepton')).toEqual({ results: [], complete: false })
  })

  it('never guesses for imports and syncs', async () => {
    const { identify } = await import('./catalog.ts')
    expect(await identify('incepton')).toBeNull()
    expect(asked).not.toContain('en.wikipedia.org')
  })
})
