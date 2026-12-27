import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Title } from '../../shared/types.ts'
import { toTitle } from '../../shared/normalize.ts'

const NOW = '2026-12-01T00:00:00.000Z'
const rows = new Map<string, Title>()

vi.mock('./db.ts', () => ({
  countStale: async () => 0,
  staleTitles: async () => [...rows.values()],
  saveRefreshed: async (ts: Title[]) => {
    const same = ts.filter((t) => rows.get(t.id)?.updatedAt === t.updatedAt)
    same.forEach((t) => rows.set(t.id, t))
    return new Set(same.map((t) => t.id))
  },
}))
// What the user does while the catalogue is being asked.
let meanwhile = () => {}
vi.mock('./catalog.ts', () => ({
  detailsFor: async () => {
    meanwhile()
    return { poster: 'https://img.example/new.jpg', overview: '', genres: [], seasons: [{ number: 1, watched: 0, total: 10 }], nextEpisode: null }
  },
}))

const { refreshBatch } = await import('./refresh.ts')

describe('refreshBatch', () => {
  beforeEach(() => {
    rows.clear()
    rows.set('a', toTitle({ id: 'a', title: 'A', kind: 'series', status: 'watching', seasons: [{ number: 1, watched: 3, total: 10 }], updatedAt: NOW }, NOW)!)
    meanwhile = () => {}
  })

  it('saves the refreshed title', async () => {
    await refreshBatch({ budgetMs: 1000, limit: 5 })
    expect(rows.get('a')?.poster).toBe('https://img.example/new.jpg')
    expect(rows.get('a')?.seasons[0].watched).toBe(3)
  })

  it('keeps an episode marked while the lookup was running', async () => {
    meanwhile = () => rows.set('a', { ...rows.get('a')!, seasons: [{ number: 1, watched: 4, total: 10 }], updatedAt: '2026-12-01T00:00:05.000Z' })
    await refreshBatch({ budgetMs: 1000, limit: 5 })
    expect(rows.get('a')?.seasons[0].watched).toBe(4)
  })

  it('does not bring back a title removed while the lookup was running', async () => {
    meanwhile = () => rows.delete('a')
    await refreshBatch({ budgetMs: 1000, limit: 5 })
    expect(rows.has('a')).toBe(false)
  })
})
