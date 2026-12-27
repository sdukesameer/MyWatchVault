import { describe, expect, it } from 'vitest'
import { ago, isTmdbImage, sized } from './format'

describe('TMDB image URLs', () => {
  it('recognises only the real TMDB image host', () => {
    expect(isTmdbImage('https://image.tmdb.org/t/p/w500/a.jpg')).toBe(true)
    expect(isTmdbImage('https://evil.example/image.tmdb.org/t/p/w500/a.jpg')).toBe(false)
    expect(isTmdbImage('https://image.tmdb.org.evil.example/t/p/w500/a.jpg')).toBe(false)
    expect(isTmdbImage('http://image.tmdb.org/t/p/w500/a.jpg')).toBe(false)
    expect(isTmdbImage('not a url')).toBe(false)
    expect(isTmdbImage(null)).toBe(false)
  })

  it('resizes TMDB images and leaves other URLs alone', () => {
    expect(sized('https://image.tmdb.org/t/p/original/a.jpg', 'w342')).toBe('https://image.tmdb.org/t/p/w342/a.jpg')
    const other = 'https://evil.example/image.tmdb.org/t/p/original/a.jpg'
    expect(sized(other, 'w342')).toBe(other)
    expect(sized(null, 'w342')).toBeNull()
  })
})

describe('ago', () => {
  it('says "1 day", not "1 days"', () => {
    const now = Date.parse('2026-12-18T10:00:00.000Z')
    expect(ago('2026-12-17T09:00:00.000Z', now)).toBe('1 day ago')
    expect(ago('2026-12-15T10:00:00.000Z', now)).toBe('3 days ago')
  })
})
