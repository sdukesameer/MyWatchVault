import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { CornerDownLeft, KeyRound, Loader2, Plus, Search, Star, WifiOff } from 'lucide-react'
import type { Candidate, Kind } from '@shared/types'
import { KINDS } from '@shared/types'
import { closeness, closest } from '@shared/fuzzy'
import { titleKey } from '@shared/progress'
import { api, ApiError } from '@/lib/api'
import { KIND_LABEL } from '@/lib/format'
import { useAddTitle, useEditor, useTitles } from '@/lib/queries'
import { Poster } from './Poster'
import { previewPath, titleSubline, useOwned } from './Cards'
import { useUnlock } from './Unlock'
import { Sheet, StatusBadge } from './ui'
import { cn } from '@/lib/cn'

const Ctx = createContext<(q?: string) => void>(() => {})
export const useSearchPalette = () => useContext(Ctx)

export function SearchProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [initial, setInitial] = useState('')
  const show = useCallback((q = '') => {
    setInitial(q)
    setOpen(true)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName)
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault()
        show()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [show])

  return (
    <Ctx.Provider value={show}>
      {children}
      <Sheet open={open} onClose={() => setOpen(false)} label="Search" wide instant>
        {open && <Palette initial={initial} close={() => setOpen(false)} />}
      </Sheet>
    </Ctx.Provider>
  )
}

type Row = { type: 'owned'; id: string } | { type: 'candidate'; c: Candidate } | { type: 'manual' }

function Palette({ initial, close }: { initial: string; close: () => void }) {
  const [q, setQ] = useState(initial)
  // The last search that finished. Its results stay on screen while the next one loads.
  const [answer, setAnswer] = useState<{ query: string; results: Candidate[]; error?: string } | null>(null)
  const [cursor, setCursor] = useState(0)
  const [manualKind, setManualKind] = useState<Kind>('series')
  const editor = useEditor()
  const { openUnlock, requestEdit } = useUnlock()
  const { data: titles = [] } = useTitles()
  const owned = useOwned()
  const navigate = useNavigate()
  const add = useAddTitle()
  const listRef = useRef<HTMLDivElement>(null)

  const query = q.trim()
  const { mine, guessed } = useMemo(() => {
    if (query.length < 1) return { mine: [], guessed: false }
    const k = titleKey(query)
    const exact = titles.filter((t) => titleKey(t.title).includes(k))
    return { mine: (exact.length ? exact : closest(query, titles)).slice(0, 5), guessed: !exact.length }
  }, [query, titles])

  const results = (query.length >= 2 && answer?.results) || []
  const state = query.length < 2 ? 'idle' : !editor ? 'locked' : answer?.query !== query ? 'loading' : answer.error ? 'error' : 'idle'

  useEffect(() => {
    if (query.length < 2 || !editor) return
    const ctl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const r = await api.search(query, ctl.signal)
        setAnswer({ query, results: r })
        setCursor(0)
      } catch (err) {
        if (ctl.signal.aborted) return
        setAnswer((a) => ({ query, results: a?.results ?? [], error: err instanceof ApiError ? err.message : 'Search failed' }))
      }
    }, 280)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [query, editor])

  const fresh = results.filter((c) => !owned(c))
  // Enter opens the first row, so a guess from the vault goes below a catalogue title that fits better.
  const vaultLast = guessed && mine.length > 0 && fresh.length > 0 && closeness(query, fresh[0].title) > closeness(query, mine[0].title)
  const ownedRows = mine.map((t) => ({ type: 'owned' as const, id: t.id }))
  const freshRows = fresh.map((c) => ({ type: 'candidate' as const, c }))
  const rows: Row[] = [
    ...(vaultLast ? [...freshRows, ...ownedRows] : [...ownedRows, ...freshRows]),
    ...(query.length >= 2 && editor && state === 'idle' ? [{ type: 'manual' as const }] : []),
  ]

  const activate = (row: Row | undefined, byKey = false) => {
    if (!row) return
    // The catalogue may still have the very name that was typed.
    if (byKey && guessed && row.type === 'owned' && state === 'loading') return
    if (row.type === 'owned') navigate(`/title/${row.id}`)
    else if (row.type === 'candidate') navigate(previewPath(row.c))
    else {
      if (!requestEdit()) return
      add.mutate({ candidate: { title: query, kind: manualKind }, status: 'plan-to-watch' }, { onSuccess: (t) => navigate(`/title/${t.id}`) })
    }
    close()
  }

  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${cursor}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  const vault = (
    <>
      {mine.length > 0 && <div className="px-3 pt-2 pb-1 text-[11px] font-medium text-ink-3">{guessed ? 'Closest in your vault' : 'In your vault'}</div>}
        {mine.map((t, n) => {
          const idx = (vaultLast ? fresh.length : 0) + n
          return (
            <button
              key={t.id}
              data-row={idx}
              onMouseEnter={() => setCursor(idx)}
              onClick={() => activate(rows[idx])}
              className={cn('flex w-full items-center gap-3 rounded-xl p-2 text-left', cursor === idx && 'bg-selected')}
            >
              <Poster src={t.poster} title={t.title} size="w185" className="w-10 shrink-0" rounded="rounded-lg" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{t.title}</div>
                <div className="truncate text-xs text-ink-3">{titleSubline(t)}</div>
              </div>
              <StatusBadge status={t.status} />
            </button>
          )
        })}
    </>
  )

  return (
    <div className="flex max-h-[85dvh] flex-col">
      <div className="flex items-center gap-3 border-b border-line px-5 py-4">
        <Search className="size-5 shrink-0 text-ink-3" />
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            if (e.target.value.trim().length < 2) setAnswer(null)
          }}
          onKeyDown={(e) => {
            // Enter that only confirms a Japanese or Chinese suggestion must not open a result.
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setCursor((c) => Math.min(rows.length - 1, c + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setCursor((c) => Math.max(0, c - 1))
            } else if (e.key === 'Enter') activate(rows[cursor], true)
          }}
          placeholder="Search movies, series, anime…"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-3"
          aria-label="Search"
          enterKeyHint="go"
          autoComplete="off"
        />
        {state === 'loading' && <Loader2 className="size-4 animate-spin text-ink-3" />}
        <kbd className="hidden rounded-md border border-line px-1.5 py-0.5 text-[11px] text-ink-3 md:block">ESC</kbd>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {query.length < 2 && !mine.length && (
          <div className="px-4 py-10 text-center text-sm text-ink-3">
            Find anything to add, or jump to a title already in your vault.
            <div className="mt-2 hidden text-xs md:block">
              Tip: press <kbd className="rounded border border-line px-1">/</kbd> or <kbd className="rounded border border-line px-1">Ctrl K</kbd> anywhere.
            </div>
          </div>
        )}

        {!vaultLast && vault}

        {state === 'locked' && (
          <button onClick={() => (close(), openUnlock())} className="mx-2 mt-3 flex w-[calc(100%-1rem)] items-center gap-3 rounded-xl border border-dashed border-line-strong p-4 text-left text-sm text-ink-2 hover:bg-hover">
            <KeyRound className="size-4 text-accent-ink" /> Unlock editing to search the catalogue and add titles.
          </button>
        )}
        {state === 'error' && (
          <div className="flex items-center gap-3 p-4 text-sm text-dropped" role="alert">
            <WifiOff className="size-4" /> {answer?.error}
          </div>
        )}
        {state === 'loading' && !results.length && (
          <div className="space-y-2 p-2">
            {[0, 1, 2].map((k) => (
              <div key={k} className="flex items-center gap-3">
                <div className="skeleton h-15 w-10 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3 w-1/2 rounded" />
                  <div className="skeleton h-2.5 w-1/4 rounded" />
                </div>
              </div>
            ))}
          </div>
        )}

        {fresh.length > 0 && <div className="px-3 pt-3 pb-1 text-[11px] font-medium text-ink-3">Add to your vault</div>}
        {fresh.map((c, n) => {
          const idx = (vaultLast ? 0 : mine.length) + n
          return (
            <div
              key={`${c.source}-${c.tmdbType}-${c.tmdbId}-${c.anilistId}-${c.tvmazeId}`}
              data-row={idx}
              onMouseEnter={() => setCursor(idx)}
              className={cn('flex items-center gap-3 rounded-xl p-2', cursor === idx && 'bg-selected')}
            >
              <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => activate(rows[idx])}>
                <Poster src={c.poster} title={c.title} size="w185" className="w-10 shrink-0" rounded="rounded-lg" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{c.title}</div>
                  <div className="flex items-center gap-2 truncate text-xs text-ink-3">
                    <span>{[c.year, KIND_LABEL[c.kind]].filter(Boolean).join(' · ')}</span>
                    {c.score && (
                      <span className="flex items-center gap-0.5">
                        <Star className="size-3 fill-current" /> {c.score.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </button>
              <button
                className="btn-ghost btn-sm shrink-0"
                disabled={add.isPending}
                onClick={() => requestEdit() && add.mutate({ candidate: c, status: 'plan-to-watch' })}
                title="Add to Plan to watch"
              >
                <Plus className="size-3.5" /> Watchlist
              </button>
              <button
                className="btn-primary btn-sm hidden shrink-0 sm:inline-flex"
                disabled={add.isPending}
                onClick={() => requestEdit() && add.mutate({ candidate: c, status: 'watching' })}
                title="Add as Watching"
              >
                Watching
              </button>
            </div>
          )
        })}

        {vaultLast && vault}

        {rows.some((r) => r.type === 'manual') &&
          (() => {
            const idx = rows.length - 1
            return (
              <div data-row={idx} onMouseEnter={() => setCursor(idx)} className={cn('mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-line p-3', cursor === idx && 'bg-selected')}>
                <span className="min-w-0 flex-1 truncate text-sm text-ink-2">
                  Not listed? Add “<span className="font-medium text-ink">{query}</span>” as
                </span>
                <select aria-label="Type" className="input w-auto py-1.5 text-xs" value={manualKind} onChange={(e) => setManualKind(e.target.value as Kind)}>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
                <button className="btn-ghost btn-sm" onClick={() => activate({ type: 'manual' })}>
                  <CornerDownLeft className="size-3.5" /> Add
                </button>
              </div>
            )
          })()}
      </div>
    </div>
  )
}
