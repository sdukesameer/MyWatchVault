/**
 *   GET  /api/export   the whole vault as JSON (a v2 backup)
 *   POST /api/import   { data, mode: 'merge' | 'replace' } — accepts v1 or v2 backups
 */
import type { Config } from '@netlify/functions'
import type { Title } from '../../shared/types.ts'
import { titleKey } from '../../shared/progress.ts'
import { titlesFromBackup } from '../../shared/normalize.ts'
import { requireEditor } from '../lib/auth.ts'
import { listTitles, replaceAllTitles, upsertTitles } from '../lib/db.ts'
import { HttpError, handler, json, methodNotAllowed, readJson } from '../lib/http.ts'

const keyOf = (t: Title) => `${t.kind}|${titleKey(t.title)}`

export default handler(async (req) => {
  const { pathname } = new URL(req.url)
  if (pathname === '/api/export') {
    if (req.method !== 'GET') return methodNotAllowed(['GET'])
    // The full backup (notes included) is for the owner only.
    await requireEditor(req)
    const titles = await listTitles()
    return json(
      { app: 'watchvault', version: 2, exportedAt: new Date().toISOString(), titles },
      { headers: { 'Content-Disposition': `attachment; filename="watchvault-${new Date().toISOString().slice(0, 10)}.json"` } },
    )
  }

  if (req.method !== 'POST') return methodNotAllowed(['POST'])
  await requireEditor(req)
  const body = await readJson<{ data?: unknown; mode?: unknown }>(req, 8_000_000)
  const now = new Date().toISOString()
  let incoming: Title[]
  try {
    incoming = titlesFromBackup(body.data, now)
  } catch (err) {
    throw new HttpError(400, 'invalid_backup', err instanceof Error ? err.message : 'Unreadable backup')
  }
  if (incoming.length > 10_000) throw new HttpError(413, 'too_large', 'At most 10,000 titles.')

  if (body.mode === 'replace') {
    await replaceAllTitles(incoming)
    return json({ added: incoming.length, skipped: 0 })
  }

  // Merge: same id wins as an update; otherwise skip titles already present.
  const existing = await listTitles()
  const ids = new Set(existing.map((t) => t.id))
  const keys = new Set(existing.map(keyOf))
  const toWrite: Title[] = []
  let skipped = 0
  for (const t of incoming) {
    if (ids.has(t.id)) toWrite.push(t)
    else if (keys.has(keyOf(t))) skipped++
    else {
      keys.add(keyOf(t))
      toWrite.push(t)
    }
  }
  await upsertTitles(toWrite)
  return json({ added: toWrite.length, skipped })
})

export const config: Config = { path: ['/api/export', '/api/import'] }
