/**
 * Editor sessions: the passcode is exchanged for an HttpOnly, SameSite=Strict
 * JWT cookie. JavaScript can't read it (so an injected script can't steal it)
 * and cross-site requests never carry it (so no CSRF).
 *
 * The signing key is SESSION_SECRET when set, otherwise derived from
 * ADMIN_PASSCODE with scrypt. Derivation means no extra variable to configure,
 * and changing the passcode signs every device out.
 */
import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { env } from './env.ts'
import { HttpError } from './http.ts'

const COOKIE = 'wv_session'
const ISSUER = 'watchvault'
const TTL_DAYS = 30
// A device that has logged in before. It grants nothing on its own; it only lets
// that device skip the site-wide login cap, so a flood of wrong guesses from
// elsewhere can't lock the owner out. Different issuer, so it can never pass as
// a session, and the cookie is only sent to /api/login.
const DEVICE_COOKIE = 'wv_device'
const DEVICE_ISSUER = 'watchvault-device'
const DEVICE_DAYS = 365

// scrypt, not a fast hash: guesses against a stolen cookie cost real work each.
const derive = (value: string) => scryptSync(value, 'watchvault-passcode-v1', 32)

let cachedBase: { from: string; base: Buffer } | null = null
/** The server's root secret: SESSION_SECRET, or one derived from the passcode. Null when neither is set. */
export function secretBase(): Buffer | null {
  const from = env.sessionSecret || env.adminPasscode
  if (!from) return null
  if (cachedBase?.from !== from) cachedBase = { from, base: env.sessionSecret ? Buffer.from(env.sessionSecret) : derive(env.adminPasscode) }
  return cachedBase.base
}

/** A key for one purpose, derived from the root secret (HMAC keeps purposes apart). */
export function derivedKey(purpose: string): Buffer | null {
  const base = secretBase()
  return base ? createHmac('sha256', base).update(purpose).digest() : null
}

function signingKey(): Uint8Array {
  const key = derivedKey('watchvault-session-v2')
  if (!key) throw new HttpError(503, 'not_configured', 'No ADMIN_PASSCODE is configured.')
  return new Uint8Array(key)
}

export function passcodeMatches(supplied: unknown): boolean {
  if (!env.adminPasscode || typeof supplied !== 'string' || !supplied) return false
  // Deriving both sides keeps the comparison constant-time and length-blind.
  return timingSafeEqual(derive(supplied), derive(env.adminPasscode))
}

const secure = (req: Request) => {
  try {
    return new URL(req.url).protocol === 'https:'
  } catch {
    return true
  }
}

export async function sessionCookie(req: Request): Promise<string> {
  const token = await new SignJWT({ role: 'editor' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${TTL_DAYS}d`)
    .sign(signingKey())
  const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${TTL_DAYS * 86400}`]
  if (secure(req)) parts.push('Secure')
  return parts.join('; ')
}

export function clearCookie(req: Request): string {
  const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0']
  if (secure(req)) parts.push('Secure')
  return parts.join('; ')
}

function readCookie(req: Request, name = COOKIE): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return null
}

export async function deviceCookie(req: Request): Promise<string> {
  const token = await new SignJWT({ role: 'device' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(DEVICE_ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${DEVICE_DAYS}d`)
    .sign(signingKey())
  const parts = [`${DEVICE_COOKIE}=${token}`, 'Path=/api/login', 'HttpOnly', 'SameSite=Strict', `Max-Age=${DEVICE_DAYS * 86400}`]
  if (secure(req)) parts.push('Secure')
  return parts.join('; ')
}

/** True when this browser has logged in successfully before. */
export async function isKnownDevice(req: Request): Promise<boolean> {
  const token = readCookie(req, DEVICE_COOKIE)
  if (!token || (!env.adminPasscode && !env.sessionSecret)) return false
  try {
    const { payload } = await jwtVerify(token, signingKey(), { issuer: DEVICE_ISSUER, algorithms: ['HS256'] })
    return payload.role === 'device'
  } catch {
    return false
  }
}

/** Local dev with no passcode set is a private machine: allow editing. */
const openDev = () => env.isDev && !env.adminPasscode

export async function isEditor(req: Request): Promise<boolean> {
  if (openDev()) return true
  const token = readCookie(req)
  if (!token || (!env.adminPasscode && !env.sessionSecret)) return false
  try {
    const { payload } = await jwtVerify(token, signingKey(), { issuer: ISSUER, algorithms: ['HS256'] })
    return payload.role === 'editor'
  } catch {
    return false
  }
}

export async function requireEditor(req: Request): Promise<void> {
  if (!(await isEditor(req))) throw new HttpError(401, 'unauthorized', 'Unlock editing with your passcode first.')
}

export async function requireReader(req: Request): Promise<void> {
  if (env.publicRead) return
  await requireEditor(req)
}

export const canLogin = () => Boolean(env.adminPasscode) || openDev()
