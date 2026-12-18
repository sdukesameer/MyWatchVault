import { db } from './db.ts'
import { HttpError } from './http.ts'

const MAX_BLOCK_SECONDS = 24 * 60 * 60

export interface RateLimitOptions {
  bucket: string
  key: string
  limit: number
  windowSeconds: number
  /** When set, each breach doubles a lockout starting at this many seconds. */
  backoffSeconds?: number
}

/**
 * Persistent rate limiting in Turso. An in-memory counter (v1) resets on
 * every cold start, which made the passcode limit easy to sidestep.
 */
export async function rateLimit(opts: RateLimitOptions): Promise<{ allowed: boolean; retryAfter: number }> {
  const c = await db()
  const id = `${opts.bucket}:${opts.key}`
  const now = Math.floor(Date.now() / 1000)
  const res = await c.execute({ sql: 'SELECT count, reset_at, blocked_until FROM rate_limits WHERE id = ?', args: [id] })
  const row = res.rows[0] as unknown as { count: number; reset_at: number; blocked_until: number | null } | undefined

  if (row?.blocked_until && row.blocked_until > now) return { allowed: false, retryAfter: row.blocked_until - now }

  const expired = !row || row.reset_at <= now
  const count = expired ? 1 : Number(row.count) + 1
  const resetAt = expired ? now + opts.windowSeconds : Number(row.reset_at)
  let blockedUntil: number | null = null
  if (count > opts.limit) {
    const breaches = count - opts.limit
    const block = opts.backoffSeconds ? Math.min(opts.backoffSeconds * 2 ** (breaches - 1), MAX_BLOCK_SECONDS) : Math.max(resetAt - now, 1)
    blockedUntil = now + block
  }
  await c.execute({
    sql: `INSERT INTO rate_limits (id, count, reset_at, blocked_until) VALUES (?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at, blocked_until = excluded.blocked_until`,
    args: [id, count, resetAt, blockedUntil],
  })
  return blockedUntil ? { allowed: false, retryAfter: blockedUntil - now } : { allowed: true, retryAfter: 0 }
}

export async function enforce(opts: RateLimitOptions): Promise<void> {
  const v = await rateLimit(opts)
  if (!v.allowed) throw new HttpError(429, 'too_many_requests', `Slow down — try again in ${Math.ceil(v.retryAfter / 60)} min.`)
}

export async function resetRateLimit(bucket: string, key: string): Promise<void> {
  const c = await db()
  await c.execute({ sql: 'DELETE FROM rate_limits WHERE id = ?', args: [`${bucket}:${key}`] })
}
