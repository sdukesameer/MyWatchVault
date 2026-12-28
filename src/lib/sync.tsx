import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { SyncReport, Title } from '@shared/types'
import { ApiError, api } from './api'
import { keys, useEditor, useSyncStatus } from './queries'
import { useToast } from '@/components/Toast'

interface SyncState {
  running: boolean
  /** "100/437" while the whole vault is being checked. Empty for quiet and single-title runs. */
  progress: string
  run: (opts?: { ids?: string[]; quiet?: boolean }) => Promise<void>
}

const Ctx = createContext<SyncState>({ running: false, progress: '', run: async () => {} })

const AUTO_SYNC_AFTER_MS = 6 * 60 * 60 * 1000
/** A full check that was cut off picks up where it stopped, if Sync is pressed again within this time. */
const CARRY_ON_MS = 30 * 60 * 1000

const isPassing = (err: unknown) => err instanceof ApiError && (err.status === 0 || err.status >= 500)
/** Tries a step again after a dropped connection or a slow function, twice at most. */
async function patiently<T>(send: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send()
    } catch (err) {
      if (!isPassing(err) || attempt > 2) throw err
      await new Promise((r) => setTimeout(r, 1000 * attempt))
    }
  }
}

/**
 * Drives the batched sync: each /api/sync call fits under Netlify's 10s limit,
 * so this loops until the server reports nothing stale. The hourly scheduled
 * function does the same in the background; this is the "do it now" path,
 * and also runs quietly on open when the last sync is old. Pressing Sync checks
 * every title, due or not; the quiet runs only take what is due.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const toast = useToast()
  const editor = useEditor()
  const status = useSyncStatus()
  const [state, setState] = useState({ running: false, progress: '' })
  const busy = useRef(false)
  const unfinished = useRef<{ before: string; total: number; done: number; at: number } | null>(null)

  const checkAll = useCallback(
    async (news: Set<string>) => {
      const kept = unfinished.current
      const carryOn = kept && Date.now() - kept.at < CARRY_ON_MS ? kept : null
      unfinished.current = null
      let before = carryOn?.before
      // Dropped titles are never checked.
      let total = carryOn?.total ?? (qc.getQueryData<Title[]>(keys.titles) ?? []).filter((t) => t.status !== 'dropped').length
      let done = carryOn?.done ?? 0
      const count = () => `${done.toLocaleString()}/${total.toLocaleString()}`
      const show = () => setState({ running: true, progress: count() })
      show()
      let skip = 0
      let left = total - done
      // Three steps in a row with nothing done means the catalogue is down.
      for (let i = 0, idle = 0; i < 400 && idle < 3; i++) {
        let r: SyncReport
        try {
          r = await patiently(() => api.sync({ all: true, before, skip }))
        } catch (err) {
          if (before) unfinished.current = { before, total, done, at: Date.now() }
          const why = isPassing(err) ? 'Press Sync to carry on' : err instanceof Error ? err.message : 'Sync failed'
          throw done ? new Error(`Stopped at ${count()}. ${why}`, { cause: err }) : err
        }
        // The server's own count, in case titles were added on another device.
        if (!before) total = r.updated + r.remaining
        before = r.before
        left = r.remaining
        skip += r.failed
        idle = r.updated ? 0 : idle + 1
        done = Math.max(0, total - left)
        r.newContent.forEach((t) => news.add(t))
        show()
        if (i % 2 === 0) await qc.invalidateQueries({ queryKey: keys.titles })
        if (left <= skip) break
        // Everything failed: likely a rate limit, so give it a moment.
        if (idle === 3) unfinished.current = { before: r.before ?? '', total, done, at: Date.now() }
        else if (idle) await new Promise((next) => setTimeout(next, 2000 * idle))
      }
      return { done, left }
    },
    [qc],
  )

  const run = useCallback(
    async ({ ids, quiet = false }: { ids?: string[]; quiet?: boolean } = {}) => {
      // One title can be refreshed beside a longer run, which keeps the count to itself.
      const beside = busy.current
      if (beside && !ids) return
      if (!beside) {
        busy.current = true
        setState({ running: true, progress: '' })
      }
      const news = new Set<string>()
      try {
        let all: { done: number; left: number } | undefined
        if (!ids && !quiet) all = await checkAll(news)
        else {
          for (let i = 0; i < 60; i++) {
            const r = await api.sync({ ids })
            r.newContent.forEach((t) => news.add(t))
            // Show refreshed artwork as it arrives rather than at the very end.
            if (i % 2 === 0) await qc.invalidateQueries({ queryKey: keys.titles })
            if (ids || r.remaining === 0 || r.checked === 0) break
          }
        }
        await qc.invalidateQueries({ queryKey: keys.titles })
        await qc.invalidateQueries({ queryKey: keys.syncStatus })
        const found = news.size ? `New episodes: ${[...news].slice(0, 3).join(', ')}${news.size > 3 ? ` +${news.size - 3}` : ''}` : ''
        if (all) {
          const missed = all.left ? `${all.left.toLocaleString()} couldn't be checked` : ''
          toast([`${all.done.toLocaleString()} checked`, missed, found || (all.left ? '' : 'Everything is up to date')].filter(Boolean).join('. '), { tone: all.left ? 'info' : 'success' })
        } else if (found) toast(found, { tone: 'success' })
        else if (!quiet) toast('Refreshed', { tone: 'success' })
      } catch (err) {
        if (!quiet) toast(err instanceof Error ? err.message : 'Sync failed', { tone: 'error' })
      } finally {
        if (!beside) {
          busy.current = false
          setState({ running: false, progress: '' })
        }
      }
    },
    [qc, toast, checkAll],
  )

  // Quiet catch-up on open, so new episodes and missing artwork appear without
  // anyone pressing Sync.
  const autoRan = useRef(false)
  useEffect(() => {
    if (autoRan.current || !editor || !status.data) return
    const last = status.data.lastSync ? Date.parse(status.data.lastSync) : 0
    if (status.data.stale > 0 && Date.now() - last > AUTO_SYNC_AFTER_MS) {
      autoRan.current = true
      // eslint-disable-next-line react-hooks/set-state-in-effect -- starts one network job per app open (autoRan guards it), and the spinner must show as it starts
      void run({ quiet: true })
    }
  }, [editor, status.data, run])

  return <Ctx.Provider value={{ ...state, run }}>{children}</Ctx.Provider>
}

export const useSync = () => useContext(Ctx)
