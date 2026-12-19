/**
 * Works out which notifications are due. Pure, so it can be tested without a
 * clock, a database or a push service.
 *
 * Episode alerts: an episode whose alert time (air time minus the device's lead)
 * falls inside the window. Date-only air times (TMDB dates, film releases) never
 * get a timed alert, since their clock time is a placeholder; they appear in
 * the daily summary instead.
 *
 * Daily summary: once per local day, at or up to two hours after the chosen
 * time, listing what airs that day in the device's timezone.
 */
import type { PushPrefs, Title } from '../../shared/types.ts'
import { seasonTag } from '../../shared/progress.ts'
import type { PushPayload } from './push.ts'

export interface AlertSubscription {
  endpoint: string
  prefs: PushPrefs
  lastDigest: string | null
}

export interface Alert {
  endpoint: string
  payload: PushPayload
  /** Set on a daily summary: the local date it covers. */
  digestDate?: string
}

const DIGEST_GRACE_MIN = 120

/** "2026-12-19" and minutes since midnight, in a timezone. */
export function localParts(unix: number, tz: string): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(unix * 1000))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

const clock = (unix: number, tz: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(unix * 1000))

function episodeText(t: Title): string {
  const ne = t.nextEpisode!
  if (ne.name === 'Release') return 'Release day'
  return ne.season ? `${seasonTag(ne.season)} · E${ne.number}` : `Episode ${ne.number}`
}

const followed = (t: Title) => t.status !== 'dropped' && !!t.nextEpisode

export function planAlerts(titles: Title[], subs: AlertSubscription[], fromSec: number, toSec: number): Alert[] {
  const alerts: Alert[] = []
  const upcoming = titles.filter(followed)

  for (const sub of subs) {
    const { lead, digest, tz } = sub.prefs

    if (lead !== null) {
      const due = upcoming
        .filter((t) => !t.nextEpisode!.dateOnly)
        .filter((t) => {
          const at = t.nextEpisode!.airingAt - lead * 60
          return at > fromSec && at <= toSec
        })
        .sort((a, b) => a.nextEpisode!.airingAt - b.nextEpisode!.airingAt)
      if (due.length === 1) {
        const t = due[0]
        const ne = t.nextEpisode!
        alerts.push({
          endpoint: sub.endpoint,
          payload: {
            title: t.title,
            body: lead === 0 ? `${episodeText(t)} is out now` : `${episodeText(t)} airs at ${clock(ne.airingAt, tz)} · in ${lead >= 60 ? `${lead / 60} h` : `${lead} min`}`,
            url: `/title/${t.id}`,
            tag: `ep-${t.id}-${ne.airingAt}`,
          },
        })
      } else if (due.length > 1) {
        alerts.push({
          endpoint: sub.endpoint,
          payload: {
            title: lead === 0 ? `${due.length} new episodes are out` : `${due.length} episodes coming up`,
            body: due.map((t) => `${t.title} · ${episodeText(t)} · ${clock(t.nextEpisode!.airingAt, tz)}`).join('\n'),
            url: '/calendar',
            tag: `eps-${toSec}`,
          },
        })
      }
    }

    if (digest) {
      const [h, m] = digest.split(':').map(Number)
      const target = h * 60 + m
      const now = localParts(toSec, tz)
      const late = now.minutes - target
      if (late >= 0 && late < DIGEST_GRACE_MIN && sub.lastDigest !== now.date) {
        const today = upcoming
          .filter((t) => localParts(t.nextEpisode!.airingAt, tz).date === now.date)
          .sort((a, b) => a.nextEpisode!.airingAt - b.nextEpisode!.airingAt)
        if (today.length) {
          alerts.push({
            endpoint: sub.endpoint,
            digestDate: now.date,
            payload: {
              title: today.length === 1 ? 'Airing today: 1 episode' : `Airing today: ${today.length} episodes`,
              body: today
                .map((t) => (t.nextEpisode!.dateOnly ? `${t.title} · ${episodeText(t)}` : `${clock(t.nextEpisode!.airingAt, tz)} · ${t.title} · ${episodeText(t)}`))
                .join('\n'),
              url: '/calendar',
              tag: `digest-${now.date}`,
            },
          })
        }
      }
    }
  }
  return alerts
}
