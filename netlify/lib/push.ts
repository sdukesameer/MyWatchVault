/**
 * Web Push: VAPID keys and delivery.
 *
 * The VAPID key pair is derived from the server's root secret (SESSION_SECRET,
 * or the passcode), so notifications need no extra configuration. Changing
 * SESSION_SECRET changes the keys; devices then turn notifications on again.
 */
import { createECDH } from 'node:crypto'
import webpush from 'web-push'
import { derivedKey } from './auth.ts'

export interface PushPayload {
  title: string
  body: string
  /** Path inside the app to open when the notification is tapped. */
  url: string
  /** Notifications with the same tag replace each other instead of stacking. */
  tag: string
}

export interface PushTarget {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

let cached: { publicKey: string; privateKey: string } | null = null
let cachedFrom: Buffer | null = null

export function vapidKeys(): { publicKey: string; privateKey: string } | null {
  const priv = derivedKey('watchvault-vapid-v1')
  if (!priv) return null
  if (cached && cachedFrom?.equals(priv)) return cached
  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(priv)
  cached = { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: priv.toString('base64url') }
  cachedFrom = priv
  return cached
}

/** Push services the browsers use. Anything else is refused, so the server never posts to an arbitrary URL. */
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/]

export function isPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname))
  } catch {
    return false
  }
}

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/
export function isPushKeys(keys: unknown): keys is PushTarget['keys'] {
  const k = keys as Record<string, unknown> | null
  return (
    !!k &&
    typeof k.p256dh === 'string' && k.p256dh.length <= 200 && B64URL.test(k.p256dh) &&
    typeof k.auth === 'string' && k.auth.length <= 100 && B64URL.test(k.auth)
  )
}

/** Apple requires a mailto: or https: subject; the site's own address will do. */
const subject = () => {
  const site = process.env.URL
  return site && site.startsWith('https://') ? site : 'https://mywatchvault.netlify.app'
}

/** Sends one notification. `gone` means the device unsubscribed and the record should be dropped. */
export async function sendPush(target: PushTarget, payload: PushPayload): Promise<{ ok: boolean; gone: boolean; status?: number }> {
  const keys = vapidKeys()
  if (!keys) return { ok: false, gone: false }
  try {
    const res = await webpush.sendNotification(target, JSON.stringify(payload), {
      vapidDetails: { subject: subject(), publicKey: keys.publicKey, privateKey: keys.privateKey },
      TTL: 6 * 3600,
      urgency: 'high',
      timeout: 8000,
    })
    return { ok: true, gone: false, status: res.statusCode }
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode
    return { ok: false, gone: status === 404 || status === 410, status }
  }
}
