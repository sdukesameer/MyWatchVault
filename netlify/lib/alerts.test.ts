import { describe, expect, it } from 'vitest'
import type { PushPrefs, Title } from '../../shared/types.ts'
import { toTitle } from '../../shared/normalize.ts'
import { localParts, planAlerts, type AlertSubscription } from './alerts.ts'

const NOW = '2026-12-19T00:00:00.000Z'
// 2026-12-19 20:00 in India (UTC+5:30) is 14:30 UTC.
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000)
const EIGHT_PM_IST = at('2026-12-19T14:30:00Z')

function title(id: string, name: string, ne: Title['nextEpisode'], status: Title['status'] = 'watching'): Title {
  const t = toTitle({ id, title: name, kind: 'anime-series', status, seasons: [{ number: 1, total: 12, watched: 3 }] }, NOW)!
  return { ...t, nextEpisode: ne }
}
const sub = (prefs: Partial<PushPrefs>, lastDigest: string | null = null): AlertSubscription => ({
  endpoint: 'https://web.push.apple.com/x',
  prefs: { lead: 0, digest: null, tz: 'Asia/Kolkata', ...prefs },
  lastDigest,
})

describe('localParts', () => {
  it('reads the local date and time in a timezone', () => {
    expect(localParts(EIGHT_PM_IST, 'Asia/Kolkata')).toEqual({ date: '2026-12-19', minutes: 20 * 60 })
    expect(localParts(EIGHT_PM_IST, 'America/New_York')).toEqual({ date: '2026-12-19', minutes: 9 * 60 + 30 })
  })
})

describe('episode alerts', () => {
  const ep = title('a', 'Frieren', { airingAt: EIGHT_PM_IST, number: 5, season: 2 })

  it('fires at air time inside the window, with the time in local terms', () => {
    const out = planAlerts([ep], [sub({ lead: 0 })], EIGHT_PM_IST - 600, EIGHT_PM_IST)
    expect(out).toHaveLength(1)
    expect(out[0].payload).toMatchObject({ title: 'Frieren', body: 'S2 · E5 is out now', url: '/title/a' })
  })

  it('fires early by the chosen lead', () => {
    const out = planAlerts([ep], [sub({ lead: 15 })], EIGHT_PM_IST - 900 - 600, EIGHT_PM_IST - 900)
    expect(out[0].payload.body).toBe('S2 · E5 airs at 8:00 PM · in 15 min')
  })

  it('does not fire outside the window, or twice across back-to-back windows', () => {
    expect(planAlerts([ep], [sub({ lead: 0 })], EIGHT_PM_IST, EIGHT_PM_IST + 600)).toHaveLength(0)
    const first = planAlerts([ep], [sub({ lead: 0 })], EIGHT_PM_IST - 600, EIGHT_PM_IST)
    const second = planAlerts([ep], [sub({ lead: 0 })], EIGHT_PM_IST, EIGHT_PM_IST + 600)
    expect(first.length + second.length).toBe(1)
  })

  it('skips date-only air times, dropped shows, and devices with alerts off', () => {
    const dateOnly = title('b', 'Film', { airingAt: EIGHT_PM_IST, number: 1, name: 'Release', dateOnly: true })
    const dropped = title('c', 'Dropped', { airingAt: EIGHT_PM_IST, number: 1 }, 'dropped')
    expect(planAlerts([dateOnly, dropped], [sub({ lead: 0 })], EIGHT_PM_IST - 600, EIGHT_PM_IST)).toHaveLength(0)
    expect(planAlerts([ep], [sub({ lead: null })], EIGHT_PM_IST - 600, EIGHT_PM_IST)).toHaveLength(0)
  })

  it('bundles several episodes in one window into one notification', () => {
    const other = title('d', 'Dandadan', { airingAt: EIGHT_PM_IST - 60, number: 3 })
    const out = planAlerts([ep, other], [sub({ lead: 0 })], EIGHT_PM_IST - 600, EIGHT_PM_IST)
    expect(out).toHaveLength(1)
    expect(out[0].payload.title).toBe('2 new episodes are out')
    expect(out[0].payload.url).toBe('/calendar')
  })
})

describe('daily summary', () => {
  const ep = title('a', 'Frieren', { airingAt: EIGHT_PM_IST, number: 5, season: 2 })
  const release = title('b', 'Film', { airingAt: at('2026-12-19T12:00:00Z'), number: 1, name: 'Release', dateOnly: true }, 'plan-to-watch')
  const tomorrow = title('c', 'Later', { airingAt: EIGHT_PM_IST + 86400, number: 1 })
  const nineAm = at('2026-12-19T03:30:00Z') // 09:00 IST

  it('sends once at the chosen local time, listing only today', () => {
    const out = planAlerts([ep, release, tomorrow], [sub({ lead: null, digest: '09:00' })], nineAm - 600, nineAm)
    expect(out).toHaveLength(1)
    expect(out[0].digestDate).toBe('2026-12-19')
    expect(out[0].payload.title).toBe('Airing today: 2 episodes')
    expect(out[0].payload.body).toBe('Film · Release day\n8:00 PM · Frieren · S2 · E5')
  })

  it('does not repeat on the same day, and catches up within two hours', () => {
    expect(planAlerts([ep], [sub({ lead: null, digest: '09:00' }, '2026-12-19')], nineAm - 600, nineAm)).toHaveLength(0)
    expect(planAlerts([ep], [sub({ lead: null, digest: '09:00' })], nineAm + 3000, nineAm + 3600)).toHaveLength(1)
    expect(planAlerts([ep], [sub({ lead: null, digest: '09:00' })], nineAm + 7200, nineAm + 7800)).toHaveLength(0)
  })

  it('stays quiet on a day with nothing airing, and before the chosen time', () => {
    expect(planAlerts([tomorrow], [sub({ lead: null, digest: '09:00' })], nineAm - 600, nineAm)).toHaveLength(0)
    expect(planAlerts([ep], [sub({ lead: null, digest: '09:00' })], nineAm - 1200, nineAm - 600)).toHaveLength(0)
  })
})
