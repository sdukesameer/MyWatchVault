/**
 * Every 10 minutes: sends the episode alerts and daily summaries that came due
 * since the last run. Does nothing (one cheap query) when no device has
 * notifications on.
 */
import type { Config } from '@netlify/functions'
import { planAlerts } from '../lib/alerts.ts'
import { deletePushSubscription, getMeta, listPushSubscriptions, listTitles, markDigestSent, setMeta } from '../lib/db.ts'
import { sendPush } from '../lib/push.ts'

export default async () => {
  try {
    const subs = await listPushSubscriptions()
    if (!subs.length) return
    const now = Math.floor(Date.now() / 1000)
    const last = (await getMeta<{ at: number }>('push_last_run'))?.at
    // Pick up where the last run stopped, but never replay more than 30 minutes.
    const from = Math.max(last ?? now - 600, now - 1800)
    const alerts = planAlerts(await listTitles(), subs, from, now)

    for (const a of alerts) {
      const sub = subs.find((s) => s.endpoint === a.endpoint)!
      const res = await sendPush(sub, a.payload)
      if (res.gone) await deletePushSubscription(sub.endpoint)
      else if (res.ok && a.digestDate) await markDigestSent(sub.endpoint, a.digestDate)
      else if (!res.ok) console.warn(`[push] ${a.payload.tag} refused: ${res.status ?? 'no answer'}`)
    }
    await setMeta('push_last_run', { at: now })
    if (alerts.length) console.log(`[push] sent ${alerts.length} notification(s)`)
  } catch (err) {
    console.error('[push] run failed', err)
  }
}

export const config: Config = { schedule: '*/10 * * * *' }
