import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Details, Title } from '../../shared/types.ts'
import { toTitle } from '../../shared/normalize.ts'

const NOW = '2026-12-01T00:00:00.000Z'
const rows = new Map<string, Title>()
const due = (cutoff: string) => [...rows.values()].filter((t) => !t.syncedAt || t.syncedAt < cutoff)

vi.mock('./db.ts', () => ({
  countStale: async (cutoff: string) => due(cutoff).length,
  staleTitles: async (limit: number, cutoff: string, skip = 0) => due(cutoff).slice(skip, skip + limit),
  saveRefreshed: async (ts: Title[]) => {
    const same = ts.filter((t) => rows.get(t.id)?.updatedAt === t.updatedAt)
    same.forEach((t) => rows.set(t.id, t))
    return new Set(same.map((t) => t.id))
  },
}))
// What the user does while the catalogue is being asked.
let meanwhile = () => {}
let answer: Partial<Details> = {}
const broken = new Set<string>()
const hanging = new Set<string>()
vi.mock('./catalog.ts', () => ({
  detailsFor: async (t: Title) => {
    meanwhile()
    if (broken.has(t.id)) throw new Error('down')
    if (hanging.has(t.id)) await new Promise(() => {})
    return { poster: 'https://img.example/new.jpg', overview: '', genres: [], seasons: [{ number: 1, watched: 0, total: 10 }], nextEpisode: null, ...answer }
  },
}))

const { refreshBatch } = await import('./refresh.ts')

describe('refreshBatch', () => {
  beforeEach(() => {
    rows.clear()
    rows.set('a', toTitle({ id: 'a', title: 'A', kind: 'series', status: 'watching', seasons: [{ number: 1, watched: 3, total: 10 }], updatedAt: NOW }, NOW)!)
    meanwhile = () => {}
    answer = {}
    broken.clear()
    hanging.clear()
  })

  it('checks the whole vault in steps when asked, even if nothing is due', async () => {
    const justNow = new Date(Date.now() - 60_000).toISOString()
    for (const id of ['a', 'b', 'c']) rows.set(id, toTitle({ id, title: id, kind: 'series', updatedAt: NOW, syncedAt: justNow }, NOW)!)
    expect(await refreshBatch({ budgetMs: 1000, limit: 2 })).toMatchObject({ checked: 0, remaining: 0 })
    const before = new Date().toISOString()
    expect(await refreshBatch({ budgetMs: 1000, limit: 2, before })).toMatchObject({ checked: 2, remaining: 1 })
    expect(await refreshBatch({ budgetMs: 1000, limit: 2, before })).toMatchObject({ checked: 1, remaining: 0 })
  })

  it('gets past titles that keep failing', async () => {
    for (const id of ['a', 'b', 'c']) rows.set(id, toTitle({ id, title: id, kind: 'series', updatedAt: NOW }, NOW)!)
    broken.add('a').add('b')
    const before = new Date().toISOString()
    const first = await refreshBatch({ budgetMs: 1000, limit: 2, before })
    expect(first).toMatchObject({ updated: 0, failed: 2, remaining: 3 })
    expect(await refreshBatch({ budgetMs: 1000, limit: 2, before, skip: first.failed })).toMatchObject({ updated: 1, remaining: 2 })
  })

  it('half an answer does not replace an exact air time or lower the episode count', async () => {
    const at = Math.floor(Date.now() / 1000) + 86_400
    rows.set('a', { ...rows.get('a')!, syncedAt: NOW, seasons: [{ number: 1, watched: 9, total: 12 }], nextEpisode: { airingAt: at, number: 13, season: 1, name: null } })
    answer = { partial: true, seasons: [{ number: 1, watched: 0, total: 8 }], nextEpisode: { airingAt: at - 3600, number: 13, season: 1, name: null, dateOnly: true } }
    await refreshBatch({ budgetMs: 1000, limit: 5 })
    expect(rows.get('a')).toMatchObject({ seasons: [{ watched: 9, total: 12 }], nextEpisode: { airingAt: at } })
    expect(rows.get('a')?.nextEpisode?.dateOnly).toBeFalsy()
  })

  it('half an answer still replaces the episodes of a title that was just re-linked', async () => {
    rows.set('a', { ...rows.get('a')!, syncedAt: null, seasons: [{ number: 1, watched: 3, total: 100 }] })
    answer = { partial: true, seasons: [{ number: 1, watched: 0, total: 12 }] }
    await refreshBatch({ budgetMs: 1000, limit: 5 })
    expect(rows.get('a')?.seasons[0]).toMatchObject({ watched: 3, total: 12 })
  })

  it('saves the others when one lookup hangs', async () => {
    rows.set('b', toTitle({ id: 'b', title: 'b', kind: 'series', updatedAt: NOW }, NOW)!)
    hanging.add('a')
    expect(await refreshBatch({ budgetMs: 50, limit: 5 })).toMatchObject({ updated: 1, failed: 1, remaining: 1 })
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
