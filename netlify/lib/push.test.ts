import { beforeAll, describe, expect, it } from 'vitest'

process.env.SESSION_SECRET = 'unit-test-session-secret'

let push: typeof import('./push.ts')
beforeAll(async () => {
  push = await import('./push.ts')
})

describe('VAPID keys', () => {
  it('derives a stable P-256 key pair from the server secret', () => {
    const a = push.vapidKeys()!
    const b = push.vapidKeys()!
    expect(a).toEqual(b)
    expect(Buffer.from(a.publicKey, 'base64url')).toHaveLength(65) // uncompressed point
    expect(Buffer.from(a.privateKey, 'base64url')).toHaveLength(32)
  })
})

describe('subscription checks', () => {
  it('accepts only the browsers’ push services over https', () => {
    expect(push.isPushEndpoint('https://web.push.apple.com/QK3x')).toBe(true)
    expect(push.isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    expect(push.isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true)
    expect(push.isPushEndpoint('http://web.push.apple.com/x')).toBe(false)
    expect(push.isPushEndpoint('https://web.push.apple.com.evil.example/x')).toBe(false)
    expect(push.isPushEndpoint('https://web.push.apple.com:8443/x')).toBe(false)
    expect(push.isPushEndpoint('https://169.254.169.254/latest')).toBe(false)
    expect(push.isPushEndpoint(42)).toBe(false)
  })

  it('accepts only well-formed keys', () => {
    // Shaped like real keys (a 65-byte point, a 16-byte secret), generated so no key-like text is committed.
    const p256dh = Buffer.alloc(65, 4).toString('base64url')
    const auth = Buffer.alloc(16, 7).toString('base64url')
    expect(push.isPushKeys({ p256dh, auth })).toBe(true)
    expect(push.isPushKeys({ p256dh: '<script>', auth: 'x' })).toBe(false)
    expect(push.isPushKeys(null)).toBe(false)
  })
})
