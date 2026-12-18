/**
 * Hourly background sync. Refreshes the titles whose metadata is more than
 * ~20 hours old, watching-first, so new episodes and air dates appear on their
 * own. Scheduled functions get 30 seconds; this uses 24.
 */
import type { Config } from '@netlify/functions'
import { getMeta, setMeta } from '../lib/db.ts'
import { purgeRateLimits } from '../lib/rateLimit.ts'
import { refreshBatch } from '../lib/refresh.ts'

export default async () => {
  try {
    const report = await refreshBatch({ budgetMs: 24_000, limit: 120 })
    if (report.newContent.length) {
      // Kept for the home screen's "new since you last looked" banner.
      const prev = (await getMeta<{ titles: string[] }>('recent_new')) ?? { titles: [] }
      await setMeta('recent_new', { at: new Date().toISOString(), titles: [...new Set([...report.newContent, ...prev.titles])].slice(0, 30) })
    }
    if (report.remaining === 0) await setMeta('last_sync', { at: new Date().toISOString() })
    console.log(`[sync-scheduled] checked ${report.checked}, new: ${report.newContent.join(', ') || 'none'}, remaining ${report.remaining}`)
  } catch (err) {
    console.error('[sync-scheduled] failed', err)
  }
  await purgeRateLimits().catch((err) => console.error('[sync-scheduled] rate-limit purge failed', err))
}

export const config: Config = { schedule: '@hourly' }
