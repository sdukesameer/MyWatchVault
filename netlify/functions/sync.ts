/**
 *   GET  /api/sync   when the last full sync finished, and what turned up new
 *   POST /api/sync   { ids?: string[] } — refresh those titles, or the stalest batch
 *                    { all: true, before?: string, skip?: number } — the next batch of the whole vault, due or not
 *
 * Time-boxed under Netlify's 10s limit; the client loops while `remaining > 0`.
 * The scheduled function (sync-scheduled.ts) does the same work every hour.
 */
import type { Config } from '@netlify/functions'
import type { SyncStatus } from '../../shared/types.ts'
import { requireEditor, requireReader } from '../lib/auth.ts'
import { countStale, getMeta, getTitles, setMeta } from '../lib/db.ts'
import { handler, json, methodNotAllowed, readJson } from '../lib/http.ts'
import { STALE_AFTER_MS, refreshBatch } from '../lib/refresh.ts'

export default handler(async (req) => {
  if (req.method === 'GET') {
    await requireReader(req)
    const [last, recent, stale] = await Promise.all([
      getMeta<{ at: string }>('last_sync'),
      getMeta<{ titles: string[] }>('recent_new'),
      countStale(new Date(Date.now() - STALE_AFTER_MS).toISOString()),
    ])
    return json({ lastSync: last?.at ?? null, recentNew: recent?.titles ?? [], stale } satisfies SyncStatus)
  }
  if (req.method !== 'POST') return methodNotAllowed(['GET', 'POST'])
  await requireEditor(req)
  const body = await readJson<{ ids?: unknown; clearNews?: unknown; all?: unknown; before?: unknown; skip?: unknown }>(req)
  if (body.clearNews) {
    await setMeta('recent_new', { titles: [] })
    return json({ ok: true })
  }
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 40) : null
  const now = new Date().toISOString()
  // Set by the server, and never in the future: with a later time the run would never end.
  const sent = typeof body.before === 'string' ? Date.parse(body.before) : NaN
  const before = body.all && !ids?.length ? (sent < Date.parse(now) ? new Date(sent).toISOString() : now) : undefined
  const skip = before && Number.isInteger(body.skip) ? Math.max(0, body.skip as number) : 0
  const report = await refreshBatch({
    budgetMs: 7000,
    // Smaller steps when someone is watching the count go up.
    limit: before ? 25 : 45,
    before,
    skip,
    titles: ids?.length ? await getTitles(ids) : undefined,
  })
  // A full run is over when only titles that can't be looked up are left. If nothing could be, it didn't happen.
  const over = report.remaining === 0 || (before && report.updated > 0 && report.remaining <= skip + report.failed)
  if (!ids?.length && over) await setMeta('last_sync', { at: new Date().toISOString() })
  if (report.newContent.length) {
    const prev = (await getMeta<{ titles: string[] }>('recent_new')) ?? { titles: [] }
    await setMeta('recent_new', { titles: [...new Set([...report.newContent, ...prev.titles])].slice(0, 30) })
  }
  return json({ ...report, before })
})

export const config: Config = { path: '/api/sync' }
