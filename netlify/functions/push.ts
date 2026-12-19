/**
 * Notifications (owner only):
 *   GET  /api/push/key          the public VAPID key a device subscribes with
 *   POST /api/push/subscribe    { subscription: { endpoint, keys }, prefs }
 *   POST /api/push/unsubscribe  { endpoint }
 *   POST /api/push/test         { endpoint } — sends a test notification now
 *
 * The scheduled function (push-scheduled.ts) sends the real ones.
 */
import type { Config } from '@netlify/functions'
import type { PushPrefs } from '../../shared/types.ts'
import { requireEditor } from '../lib/auth.ts'
import { deletePushSubscription, listPushSubscriptions, savePushSubscription } from '../lib/db.ts'
import { HttpError, fail, handler, json, methodNotAllowed, pathAfter, readJson } from '../lib/http.ts'
import { isPushEndpoint, isPushKeys, sendPush, vapidKeys } from '../lib/push.ts'

const LEADS = [0, 15, 30, 60]

function toPrefs(v: unknown): PushPrefs {
  const p = (v ?? {}) as Record<string, unknown>
  const lead = p.lead === null ? null : Number(p.lead)
  if (lead !== null && !LEADS.includes(lead)) throw new HttpError(400, 'invalid_prefs', 'Unknown alert time.')
  const digest = p.digest === null || p.digest === '' || p.digest === undefined ? null : String(p.digest)
  if (digest !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(digest)) throw new HttpError(400, 'invalid_prefs', 'The summary time must look like 08:30.')
  const tz = String(p.tz ?? '').slice(0, 64)
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
  } catch {
    throw new HttpError(400, 'invalid_prefs', 'Unknown timezone.')
  }
  return { lead, digest, tz }
}

export default handler(async (req) => {
  const action = pathAfter(req, '/api/push')
  await requireEditor(req)

  if (action === 'key') {
    if (req.method !== 'GET') return methodNotAllowed(['GET'])
    const keys = vapidKeys()
    if (!keys) return fail(503, 'not_configured', 'Set an admin passcode first.')
    return json({ publicKey: keys.publicKey })
  }

  if (req.method !== 'POST') return methodNotAllowed(['POST'])
  const body = await readJson<Record<string, unknown>>(req, 20_000)

  if (action === 'subscribe') {
    const sub = (body.subscription ?? {}) as Record<string, unknown>
    if (!isPushEndpoint(sub.endpoint) || !isPushKeys(sub.keys)) throw new HttpError(400, 'invalid_subscription', 'This browser gave an unusable subscription.')
    // A single owner: keep it to a sensible number of devices.
    const existing = await listPushSubscriptions()
    if (existing.length >= 20 && !existing.some((s) => s.endpoint === sub.endpoint)) throw new HttpError(409, 'too_many_devices', 'Turn notifications off on an old device first.')
    await savePushSubscription({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, prefs: toPrefs(body.prefs) })
    return json({ ok: true })
  }

  if (action === 'unsubscribe') {
    if (typeof body.endpoint === 'string') await deletePushSubscription(body.endpoint)
    return json({ ok: true })
  }

  if (action === 'test') {
    const sub = (await listPushSubscriptions()).find((s) => s.endpoint === body.endpoint)
    if (!sub) throw new HttpError(404, 'not_subscribed', 'Turn notifications on first.')
    const res = await sendPush(sub, { title: 'WatchVault', body: 'Notifications are working. You’ll hear about new episodes here.', url: '/calendar', tag: 'test' })
    if (res.gone) await deletePushSubscription(sub.endpoint)
    if (!res.ok) throw new HttpError(502, 'push_failed', res.gone ? 'This device unsubscribed — turn notifications on again.' : `The push service refused it (${res.status ?? 'no answer'}).`)
    return json({ ok: true })
  }

  throw new HttpError(404, 'not_found')
})

export const config: Config = { path: '/api/push/*' }
