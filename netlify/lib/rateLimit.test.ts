import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

// A throwaway SQLite file, so the test never touches a real database.
process.env.TURSO_DATABASE_URL = pathToFileURL(join(mkdtempSync(join(tmpdir(), 'wv-rl-')), 'test.db')).href
process.env.TURSO_AUTH_TOKEN = ''

let rl: typeof import('./rateLimit.ts')
beforeAll(async () => {
  rl = await import('./rateLimit.ts')
})

describe('rateLimit', () => {
  it('lets exactly `limit` requests through when they arrive all at once', async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, () => rl.rateLimit({ bucket: 'test', key: 'burst', limit: 5, windowSeconds: 600 })),
    )
    expect(results.filter((r) => r.allowed)).toHaveLength(5)
  })

  it('keeps blocking with a growing lockout', async () => {
    const opts = { bucket: 'test', key: 'backoff', limit: 1, windowSeconds: 600, backoffSeconds: 60 }
    expect((await rl.rateLimit(opts)).allowed).toBe(true)
    const first = await rl.rateLimit(opts)
    expect(first.allowed).toBe(false)
    expect(first.retryAfter).toBe(60)
    expect((await rl.rateLimit(opts)).allowed).toBe(false)
  })

  it('starts fresh after a reset', async () => {
    const opts = { bucket: 'test', key: 'reset', limit: 1, windowSeconds: 600 }
    await rl.rateLimit(opts)
    expect((await rl.rateLimit(opts)).allowed).toBe(false)
    await rl.resetRateLimit('test', 'reset')
    expect((await rl.rateLimit(opts)).allowed).toBe(true)
  })
})
