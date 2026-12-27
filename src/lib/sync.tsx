import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { keys, useEditor, useSyncStatus } from './queries'
import { useToast } from '@/components/Toast'

interface SyncState {
  running: boolean
  checked: number
  remaining: number
  run: (opts?: { ids?: string[]; quiet?: boolean }) => Promise<void>
}

const Ctx = createContext<SyncState>({ running: false, checked: 0, remaining: 0, run: async () => {} })

const AUTO_SYNC_AFTER_MS = 6 * 60 * 60 * 1000

/**
 * Drives the batched sync: each /api/sync call fits under Netlify's 10s limit,
 * so this loops until the server reports nothing stale. The hourly scheduled
 * function does the same in the background; this is the "do it now" path,
 * and also runs quietly on open when the last sync is old.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const toast = useToast()
  const editor = useEditor()
  const status = useSyncStatus()
  const [state, setState] = useState({ running: false, checked: 0, remaining: 0 })
  const busy = useRef(false)

  const run = useCallback(
    async ({ ids, quiet = false }: { ids?: string[]; quiet?: boolean } = {}) => {
      if (busy.current) return
      busy.current = true
      setState({ running: true, checked: 0, remaining: 0 })
      const news = new Set<string>()
      let checked = 0
      try {
        for (let i = 0; i < 60; i++) {
          const r = await api.sync(ids)
          checked += r.checked
          r.newContent.forEach((t) => news.add(t))
          setState({ running: true, checked, remaining: r.remaining })
          // Show refreshed artwork as it arrives rather than at the very end.
          if (i % 2 === 0 || r.remaining === 0) await qc.invalidateQueries({ queryKey: keys.titles })
          if (ids || r.remaining === 0 || r.checked === 0) break
        }
        await qc.invalidateQueries({ queryKey: keys.titles })
        await qc.invalidateQueries({ queryKey: keys.syncStatus })
        if (news.size) toast(`New episodes: ${[...news].slice(0, 3).join(', ')}${news.size > 3 ? ` +${news.size - 3}` : ''}`, { tone: 'success' })
        else if (!quiet) toast(ids ? 'Refreshed' : `Everything is up to date (${checked} checked)`, { tone: 'success' })
      } catch (err) {
        if (!quiet) toast(err instanceof Error ? err.message : 'Sync failed', { tone: 'error' })
      } finally {
        busy.current = false
        setState((s) => ({ ...s, running: false }))
      }
    },
    [qc, toast],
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
