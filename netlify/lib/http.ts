import type { ApiError } from '../../shared/types.ts'
import { env } from './env.ts'

const BASE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  // A Headers object, so several Set-Cookie values survive the merge.
  const headers = new Headers(init.headers)
  for (const [k, v] of Object.entries(BASE_HEADERS)) if (!headers.has(k)) headers.set(k, v)
  return new Response(JSON.stringify(body), { ...init, headers })
}

export function fail(status: number, error: string, detail?: string, headers?: Record<string, string>): Response {
  const body: ApiError = detail ? { error, detail } : { error }
  return json(body, { status, headers })
}

export const unauthorized = () => fail(401, 'unauthorized', 'Unlock editing with your passcode first.')
export const notFound = () => fail(404, 'not_found')
export const methodNotAllowed = (allowed: string[]) => fail(405, 'method_not_allowed', undefined, { Allow: allowed.join(', ') })

/** Thrown inside a handler to answer with a specific status. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    public detail?: string,
  ) {
    super(detail ?? code)
  }
}

/**
 * Mutations must come from this site. SameSite=Strict on the session cookie
 * already stops cross-site requests from carrying it; this is a second fence
 * that also covers the unauthenticated endpoints.
 */
function sameOrigin(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true
  const origin = req.headers.get('origin')
  if (!origin) return req.headers.get('sec-fetch-site') === 'same-origin' || env.isDev
  try {
    return new URL(origin).host === new URL(req.url).host || (env.isDev && /^(localhost|127\.0\.0\.1|192\.168\.|10\.)/.test(new URL(origin).hostname))
  } catch {
    return false
  }
}

/**
 * Wraps a handler: origin check, HttpError → JSON, and anything unexpected
 * becomes a logged 500; the error itself never reaches the client.
 */
export function handler(fn: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req) => {
    if (!sameOrigin(req)) return fail(403, 'forbidden_origin')
    try {
      return await fn(req)
    } catch (err) {
      if (err instanceof HttpError) return fail(err.status, err.code, err.detail)
      console.error('[watchvault] unhandled error', err)
      return fail(500, 'internal_error', 'Something went wrong on the server. Details are in the function log.')
    }
  }
}

export function clientIp(req: Request): string {
  // Only the address Netlify itself sets; X-Forwarded-For is client-writable.
  return req.headers.get('x-nf-client-connection-ip') || 'local'
}

export async function readJson<T>(req: Request, maxBytes = 2_000_000): Promise<T> {
  const text = await req.text()
  if (text.length > maxBytes) throw new HttpError(413, 'too_large')
  let body: unknown
  try {
    body = JSON.parse(text || '{}')
  } catch {
    throw new HttpError(400, 'invalid_json')
  }
  // `null` and bare values are valid JSON, but every caller reads fields off the body.
  if (!body || typeof body !== 'object') throw new HttpError(400, 'invalid_json')
  return body as T
}

/** Last path segment after a prefix, e.g. ('/api/titles/abc', '/api/titles') → 'abc'. */
export function pathAfter(req: Request, prefix: string): string {
  const { pathname } = new URL(req.url)
  if (!pathname.startsWith(prefix)) return ''
  try {
    return decodeURIComponent(pathname.slice(prefix.length).replace(/^\/+|\/+$/g, ''))
  } catch {
    throw new HttpError(400, 'invalid_path')
  }
}

/** Runs async work with a cap on concurrency, stopping new work past a deadline. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
  deadline = Number.POSITIVE_INFINITY,
): Promise<(R | undefined)[]> {
  const results: (R | undefined)[] = new Array(items.length)
  let next = 0
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length && Date.now() < deadline) {
      const i = next++
      try {
        results[i] = await worker(items[i], i)
      } catch (err) {
        console.warn('[mapLimit]', err instanceof Error ? err.message : err)
      }
    }
  })
  await Promise.all(runners)
  return results
}
