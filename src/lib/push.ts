/**
 * Notifications on this device. iPhone and iPad only allow web notifications
 * for an app opened from the Home Screen (iOS 16.4+), and the permission must
 * be asked for straight from a tap.
 */
import type { PushPrefs } from '@shared/types'
import { api } from './api'

export type PushSupport = 'ok' | 'needs-install' | 'unsupported'

const isApple = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

export function pushSupport(): PushSupport {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok'
  return isApple() && !isStandalone() ? 'needs-install' : 'unsupported'
}

export const defaultPrefs = (): PushPrefs => ({ lead: 0, digest: '09:00', tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' })

const PREFS_KEY = 'wv2_push_prefs'
export function savedPrefs(): PushPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as PushPrefs | null
    // The timezone always follows the device, in case you travel.
    return p ? { ...p, tz: defaultPrefs().tz } : defaultPrefs()
  } catch {
    return defaultPrefs()
  }
}

async function registration(): Promise<ServiceWorkerRegistration> {
  return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'))
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'ok') return null
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? reg.pushManager.getSubscription() : null
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** Call straight from a tap. Returns the new subscription, or throws with a readable message. */
export async function enablePush(prefs: PushPrefs): Promise<PushSubscription> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked for WatchVault in your settings.' : 'Notifications were not allowed.')
  const [reg, { publicKey }] = await Promise.all([registration(), api.pushKey()])
  // Start clean: an old subscription may belong to a previous server key.
  await (await reg.pushManager.getSubscription())?.unsubscribe()
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
  await api.pushSubscribe(sub.toJSON(), prefs)
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  return sub
}

export async function updatePush(sub: PushSubscription, prefs: PushPrefs): Promise<void> {
  await api.pushSubscribe(sub.toJSON(), prefs)
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
}

export async function disablePush(sub: PushSubscription): Promise<void> {
  await api.pushUnsubscribe(sub.endpoint).catch(() => {})
  await sub.unsubscribe()
}
