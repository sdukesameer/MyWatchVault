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
 *
 * The count is bumped in one atomic upsert (read and write in a single
 * statement), so a burst of parallel requests can't all read the same count
 * and slip under the limit together.
 */
export async function rateLimit(opts: RateLimitOptions): Promise<{ allowed: boolean; retryAfter: number }> {
  const c = await db()
  const id = `${opts.bucket}:${opts.key}`
  const now = Math.floor(Date.now() / 1000)
  const res = await c.execute({
    sql: `INSERT INTO rate_limits (id, count, reset_at, blocked_until) VALUES (?, 1, ?, NULL)
          ON CONFLICT(id) DO UPDATE SET
            count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
            reset_at = CASE WHEN rate_limits.reset_at <= ? THEN ? ELSE rate_limits.reset_at END
          RETURNING count, reset_at, blocked_until`,
    args: [id, now + opts.windowSeconds, now, now, now + opts.windowSeconds],
  })
  const row = res.rows[0] as unknown as { count: number; reset_at: number; blocked_until: number | null }
  const count = Number(row.count)
  const resetAt = Number(row.reset_at)
  const blocked = row.blocked_until ? Number(row.blocked_until) : 0

  if (blocked > now) return { allowed: false, retryAfter: blocked - now }
  if (count <= opts.limit) return { allowed: true, retryAfter: 0 }

  const breaches = count - opts.limit
  const block = opts.backoffSeconds ? Math.min(opts.backoffSeconds * 2 ** (breaches - 1), MAX_BLOCK_SECONDS) : Math.max(resetAt - now, 1)
  const until = now + block
  // MAX keeps a longer lockout that a parallel request may already have set.
  await c.execute({ sql: 'UPDATE rate_limits SET blocked_until = MAX(COALESCE(blocked_until, 0), ?) WHERE id = ?', args: [until, id] })
  return { allowed: false, retryAfter: block }
}

export async function enforce(opts: RateLimitOptions): Promise<void> {
  const v = await rateLimit(opts)
  if (!v.allowed) throw new HttpError(429, 'too_many_requests', `Slow down — try again in ${Math.ceil(v.retryAfter / 60)} min.`)
}

export async function resetRateLimit(bucket: string, key: string): Promise<void> {
  const c = await db()
  await c.execute({ sql: 'DELETE FROM rate_limits WHERE id = ?', args: [`${bucket}:${key}`] })
}

/** Drops rows whose window and lockout have both ended, so the table stays small. */
export async function purgeRateLimits(): Promise<void> {
  const c = await db()
  const now = Math.floor(Date.now() / 1000)
  await c.execute({ sql: 'DELETE FROM rate_limits WHERE reset_at < ? AND (blocked_until IS NULL OR blocked_until < ?)', args: [now, now] })
}
