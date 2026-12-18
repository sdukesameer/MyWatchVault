import { beforeAll, describe, expect, it } from 'vitest'

process.env.ADMIN_PASSCODE = 'test-passcode-for-unit-tests'
delete process.env.SESSION_SECRET
delete process.env.WATCHVAULT_DEV
delete process.env.NETLIFY_DEV

let auth: typeof import('./auth.ts')
beforeAll(async () => {
  auth = await import('./auth.ts')
})

const req = (cookie?: string) => new Request('https://vault.example/api/session', { headers: cookie ? { cookie } : {} })
const cookieValue = (setCookie: string) => setCookie.split(';')[0]

describe('sessions and known devices', () => {
  it('accepts a session cookie as an editor', async () => {
    const c = cookieValue(await auth.sessionCookie(req()))
    expect(await auth.isEditor(req(c))).toBe(true)
  })

  it('never accepts a device cookie as a session', async () => {
    const device = cookieValue(await auth.deviceCookie(req()))
    const asSession = device.replace(/^wv_device=/, 'wv_session=')
    expect(await auth.isEditor(req(asSession))).toBe(false)
    expect(await auth.isKnownDevice(req(device))).toBe(true)
  })

  it('never accepts a session cookie as a device', async () => {
    const session = cookieValue(await auth.sessionCookie(req()))
    expect(await auth.isKnownDevice(req(session.replace(/^wv_session=/, 'wv_device=')))).toBe(false)
  })

  it('rejects missing or tampered cookies', async () => {
    expect(await auth.isEditor(req())).toBe(false)
    const c = cookieValue(await auth.sessionCookie(req()))
    expect(await auth.isEditor(req(c.slice(0, -2) + 'xx'))).toBe(false)
    expect(await auth.isKnownDevice(req('wv_device=nonsense'))).toBe(false)
  })

  it('limits the device cookie to the login endpoint', async () => {
    const set = await auth.deviceCookie(req())
    expect(set).toContain('Path=/api/login')
    expect(set).toContain('HttpOnly')
    expect(set).toContain('SameSite=Strict')
  })

  it('checks the passcode', () => {
    expect(auth.passcodeMatches('test-passcode-for-unit-tests')).toBe(true)
    expect(auth.passcodeMatches('wrong')).toBe(false)
    expect(auth.passcodeMatches(undefined)).toBe(false)
  })
})
