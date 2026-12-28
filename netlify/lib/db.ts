/**
 * Turso storage.
 *
 * One row per title. The full title is stored as JSON in `data` (so adding a
 * field never needs a migration) with the columns the server filters or sorts
 * on copied alongside it.
 *
 * v1 kept the whole vault as a single JSON blob in `vault`, rewritten on every
 * edit. On first use that row is copied into `titles`; the old row is left
 * untouched, so rolling back to v1 still finds its data.
 */
import { createClient, type Client, type InStatement } from '@libsql/client'
import { mkdirSync } from 'node:fs'
import type { PushPrefs, Title } from '../../shared/types.ts'
import { toTitle } from '../../shared/normalize.ts'
import { env } from './env.ts'

let client: Client | null = null
let ready: Promise<void> | null = null

function getClient(): Client {
  if (client) return client
  const url = env.databaseUrl
  if (url.startsWith('file:')) mkdirSync('.data', { recursive: true })
  client = createClient({ url, authToken: env.databaseAuthToken })
  return client
}

const SCHEMA: InStatement[] = [
  `CREATE TABLE IF NOT EXISTS titles (
     id TEXT PRIMARY KEY,
     data TEXT NOT NULL,
     status TEXT NOT NULL,
     kind TEXT NOT NULL,
     added_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     synced_at TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS titles_synced ON titles (synced_at)`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
     id TEXT PRIMARY KEY,
     count INTEGER NOT NULL,
     reset_at INTEGER NOT NULL,
     blocked_until INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
     endpoint TEXT PRIMARY KEY,
     keys TEXT NOT NULL,
     prefs TEXT NOT NULL,
     last_digest TEXT,
     created_at TEXT NOT NULL
   )`,
]

async function migrateLegacyVault(db: Client): Promise<void> {
  const done = await db.execute({ sql: 'SELECT value FROM meta WHERE key = ?', args: ['legacy_migrated'] })
  if (done.rows.length) return

  const hasVault = await db.execute(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vault'`)
  let imported = 0
  if (hasVault.rows.length) {
    const row = await db.execute('SELECT data FROM vault WHERE id = 1')
    const raw = row.rows[0]?.data
    if (typeof raw === 'string') {
      const parsed = JSON.parse(raw) as { library?: unknown[] }
      const now = new Date().toISOString()
      const titles = (parsed.library ?? []).map((r) => toTitle(r, now)).filter((t): t is Title => t !== null)
      await upsertTitles(titles, db)
      imported = titles.length
    }
  }
  await db.execute({
    sql: 'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)',
    args: ['legacy_migrated', JSON.stringify({ at: new Date().toISOString(), imported })],
  })
  if (imported) console.log(`[db] migrated ${imported} titles from the v1 vault`)
}

/** The client, with the schema created and the v1 vault migrated. */
export async function db(): Promise<Client> {
  const c = getClient()
  if (!ready) {
    ready = (async () => {
      await c.batch(SCHEMA, 'write')
      await migrateLegacyVault(c)
    })().catch((err) => {
      ready = null // let the next request retry instead of caching a failure
      throw err
    })
  }
  await ready
  return c
}

const rowArgs = (t: Title) => [t.id, JSON.stringify(t), t.status, t.kind, t.addedAt, t.updatedAt, t.syncedAt]

const UPSERT = `INSERT INTO titles (id, data, status, kind, added_at, updated_at, synced_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET data = excluded.data, status = excluded.status, kind = excluded.kind,
    added_at = excluded.added_at, updated_at = excluded.updated_at, synced_at = excluded.synced_at`

export async function upsertTitles(titles: Title[], c?: Client): Promise<void> {
  if (!titles.length) return
  const conn = c ?? (await db())
  // Turso batches are transactions; keep each comfortably sized.
  for (let i = 0; i < titles.length; i += 200) {
    await conn.batch(
      titles.slice(i, i + 200).map((t) => ({ sql: UPSERT, args: rowArgs(t) })),
      'write',
    )
  }
}

/**
 * Saves refreshed titles, except any edited or removed since they were read. The check is part
 * of the write, so an edit landing at the same moment is never overwritten. Returns the ids saved.
 */
export async function saveRefreshed(titles: Title[]): Promise<Set<string>> {
  const saved = new Set<string>()
  if (!titles.length) return saved
  const c = await db()
  for (let i = 0; i < titles.length; i += 200) {
    const chunk = titles.slice(i, i + 200)
    const res = await c.batch(
      chunk.map((t) => ({
        sql: 'UPDATE titles SET data = ?, status = ?, kind = ?, synced_at = ? WHERE id = ? AND updated_at = ?',
        args: [JSON.stringify(t), t.status, t.kind, t.syncedAt, t.id, t.updatedAt],
      })),
      'write',
    )
    res.forEach((r, n) => {
      if (r.rowsAffected) saved.add(chunk[n].id)
    })
  }
  return saved
}

function parseRow(data: unknown): Title | null {
  if (typeof data !== 'string') return null
  try {
    // Normalised on the way out too, so a row written by an older build still
    // renders with every field present.
    return toTitle(JSON.parse(data), new Date().toISOString())
  } catch {
    return null
  }
}

export async function listTitles(): Promise<Title[]> {
  const c = await db()
  const res = await c.execute('SELECT data FROM titles ORDER BY added_at DESC')
  return res.rows.map((r) => parseRow(r.data)).filter((t): t is Title => t !== null)
}

export async function getTitle(id: string): Promise<Title | null> {
  const c = await db()
  const res = await c.execute({ sql: 'SELECT data FROM titles WHERE id = ?', args: [id] })
  return parseRow(res.rows[0]?.data)
}

export async function getTitles(ids: string[]): Promise<Title[]> {
  if (!ids.length) return []
  const c = await db()
  const out: Title[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200)
    const res = await c.execute({
      sql: `SELECT data FROM titles WHERE id IN (${chunk.map(() => '?').join(',')})`,
      args: chunk,
    })
    for (const r of res.rows) {
      const t = parseRow(r.data)
      if (t) out.push(t)
    }
  }
  return out
}

/** Titles whose metadata is the stalest, for the background sync. */
export async function staleTitles(limit: number, olderThanIso: string, skip = 0): Promise<Title[]> {
  const c = await db()
  const res = await c.execute({
    sql: `SELECT data FROM titles
          WHERE status != 'dropped' AND (synced_at IS NULL OR synced_at < ?)
          ORDER BY CASE status WHEN 'watching' THEN 0 WHEN 'plan-to-watch' THEN 1 WHEN 'on-hold' THEN 2 ELSE 3 END,
                   synced_at IS NOT NULL, synced_at
          LIMIT ? OFFSET ?`,
    args: [olderThanIso, limit, skip],
  })
  return res.rows.map((r) => parseRow(r.data)).filter((t): t is Title => t !== null)
}

export async function countStale(olderThanIso: string): Promise<number> {
  const c = await db()
  const res = await c.execute({
    sql: `SELECT COUNT(*) AS n FROM titles WHERE status != 'dropped' AND (synced_at IS NULL OR synced_at < ?)`,
    args: [olderThanIso],
  })
  return Number(res.rows[0]?.n ?? 0)
}

export async function deleteTitles(ids: string[]): Promise<void> {
  if (!ids.length) return
  const c = await db()
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200)
    await c.execute({ sql: `DELETE FROM titles WHERE id IN (${chunk.map(() => '?').join(',')})`, args: chunk })
  }
}

/** Swaps the whole vault in one transaction: either every title lands or nothing changes. */
export async function replaceAllTitles(titles: Title[]): Promise<void> {
  const c = await db()
  await c.batch([{ sql: 'DELETE FROM titles', args: [] }, ...titles.map((t) => ({ sql: UPSERT, args: rowArgs(t) }))], 'write')
}

export async function getMeta<T>(key: string): Promise<T | null> {
  const c = await db()
  const res = await c.execute({ sql: 'SELECT value FROM meta WHERE key = ?', args: [key] })
  const raw = res.rows[0]?.value
  if (typeof raw !== 'string') return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const c = await db()
  await c.execute({ sql: 'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', args: [key, JSON.stringify(value)] })
}

// ── Push subscriptions ──────────────────────────────────────────────────

export interface StoredSubscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
  prefs: PushPrefs
  /** Local date ("2026-12-19") the last daily summary went out. */
  lastDigest: string | null
}

export async function savePushSubscription(s: Omit<StoredSubscription, 'lastDigest'>): Promise<void> {
  const c = await db()
  await c.execute({
    sql: `INSERT INTO push_subscriptions (endpoint, keys, prefs, created_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(endpoint) DO UPDATE SET keys = excluded.keys, prefs = excluded.prefs`,
    args: [s.endpoint, JSON.stringify(s.keys), JSON.stringify(s.prefs), new Date().toISOString()],
  })
}

export async function deletePushSubscription(endpoint: string): Promise<void> {
  const c = await db()
  await c.execute({ sql: 'DELETE FROM push_subscriptions WHERE endpoint = ?', args: [endpoint] })
}

export async function listPushSubscriptions(): Promise<StoredSubscription[]> {
  const c = await db()
  const res = await c.execute('SELECT endpoint, keys, prefs, last_digest FROM push_subscriptions')
  const out: StoredSubscription[] = []
  for (const r of res.rows) {
    try {
      out.push({ endpoint: String(r.endpoint), keys: JSON.parse(String(r.keys)), prefs: JSON.parse(String(r.prefs)), lastDigest: r.last_digest ? String(r.last_digest) : null })
    } catch {
      /* skip an unreadable row */
    }
  }
  return out
}

export async function markDigestSent(endpoint: string, localDate: string): Promise<void> {
  const c = await db()
  await c.execute({ sql: 'UPDATE push_subscriptions SET last_digest = ? WHERE endpoint = ?', args: [localDate, endpoint] })
}
