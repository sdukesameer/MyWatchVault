import type { Config } from '@netlify/functions'
import type { Session } from '../../shared/types.ts'
import { canLogin, clearCookie, deviceCookie, isEditor, isKnownDevice, passcodeMatches, sessionCookie } from '../lib/auth.ts'
import { clientIp, fail, handler, json, methodNotAllowed, readJson } from '../lib/http.ts'
import { rateLimit, resetRateLimit } from '../lib/rateLimit.ts'
import { env } from '../lib/env.ts'

async function login(req: Request): Promise<Response> {
  if (!env.adminPasscode) return fail(503, 'not_configured', 'No ADMIN_PASSCODE is set on the server.')
  const ip = clientIp(req)
  // Five tries, then 15 min, doubling on each further miss (cap 24h)…
  const mine = await rateLimit({ bucket: 'login', key: ip, limit: 5, windowSeconds: 15 * 60, backoffSeconds: 15 * 60 })
  // …and a ceiling across every address, against guesses spread over many IPs.
  // A device that has logged in before skips it, so filling that ceiling with
  // wrong guesses can't lock the owner out.
  const known = mine.allowed && (await isKnownDevice(req))
  const everyone = mine.allowed && !known ? await rateLimit({ bucket: 'login', key: '*', limit: 40, windowSeconds: 60 * 60 }) : mine
  if (!mine.allowed || !everyone.allowed) {
    const retryAfter = Math.max(mine.retryAfter, everyone.retryAfter)
    return fail(429, 'too_many_attempts', `Too many attempts — try again in ${Math.ceil(retryAfter / 60)} min.`, {
      'Retry-After': String(retryAfter),
    })
  }
  const body = await readJson<{ passcode?: unknown }>(req, 10_000)
  if (!passcodeMatches(body.passcode)) return fail(401, 'invalid_passcode', 'That passcode is not right.')
  await resetRateLimit('login', ip)
  const headers = new Headers()
  headers.append('Set-Cookie', await sessionCookie(req))
  headers.append('Set-Cookie', await deviceCookie(req))
  return json({ editor: true, canLogin: true } satisfies Session, { headers })
}

export default handler(async (req) => {
  const { pathname } = new URL(req.url)
  if (pathname === '/api/session') {
    if (req.method !== 'GET') return methodNotAllowed(['GET'])
    return json({ editor: await isEditor(req), canLogin: canLogin() } satisfies Session)
  }
  if (pathname === '/api/logout') {
    if (req.method !== 'POST') return methodNotAllowed(['POST'])
    return json({ editor: false, canLogin: canLogin() } satisfies Session, { headers: { 'Set-Cookie': clearCookie(req) } })
  }
  if (req.method !== 'POST') return methodNotAllowed(['POST'])
  return login(req)
})

export const config: Config = { path: ['/api/session', '/api/login', '/api/logout'] }
