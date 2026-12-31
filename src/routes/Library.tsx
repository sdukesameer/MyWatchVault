import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigationType, useSearchParams } from 'react-router-dom'
import { Check, CheckSquare, LayoutGrid, List, Search, SlidersHorizontal, Tag, Trash2, X } from 'lucide-react'
import type { Status, Title } from '@shared/types'
import { STATUSES } from '@shared/types'
import { isEpisodic, watchedCount, totalCount } from '@shared/progress'
import { TitleCard, titleSubline } from '@/components/Cards'
import { Poster } from '@/components/Poster'
import { useSearchPalette } from '@/components/SearchPalette'
import { useUnlock } from '@/components/Unlock'
import { Empty, EpisodeStrip, Segmented, StatusBadge, StatusMenu, Stars } from '@/components/ui'
import { STATUS_LABEL, STATUS_TONE, KIND_LABEL, plural } from '@/lib/format'
import { useBulk, useTitles } from '@/lib/queries'
import { closestInLibrary, filterLibrary, genresOf, kindMatches, type KindFilter, type LibraryFilter, type SortKey } from '@/lib/select'
import { cn } from '@/lib/cn'

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'recent', label: 'Recently added' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'rating', label: 'My rating' },
  { value: 'score', label: 'Public score' },
  { value: 'year', label: 'Release year' },
  { value: 'progress', label: 'Most watched' },
]

const PAGE = 120
// Coming back from a title draws as many rows as before, so the scroll position still exists.
let lastShown = PAGE

export default function Library() {
  const { data: titles = [] } = useTitles()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('wv2_view') as 'grid' | 'list') || 'grid')
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const back = useNavigationType() === 'POP'
  const [shown, setShown] = useState(() => (back ? lastShown : PAGE))
  useEffect(() => { lastShown = shown }, [shown])
  const [showFilters, setShowFilters] = useState(false)
  const bulk = useBulk()
  const { requestEdit } = useUnlock()
  const openSearch = useSearchPalette()

  const filter: LibraryFilter = {
    q: params.get('q') ?? '',
    kind: (params.get('kind') as KindFilter) || 'all',
    status: (params.get('status') as LibraryFilter['status']) || 'all',
    genre: params.get('genre') ?? '',
    minRating: Number(params.get('rating')) || 0,
    sort: (params.get('sort') as SortKey) || 'recent',
  }
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (!v || v === 'all' || v === '0' || (k === 'sort' && v === 'recent')) next.delete(k)
    else next.set(k, v)
    setParams(next, { replace: true })
    setShown(PAGE)
  }
  // One update: two set() calls would each start from the same params, and the second would undo the first.
  const clearFilters = () => {
    const next = new URLSearchParams(params)
    next.delete('genre')
    next.delete('rating')
    setParams(next, { replace: true })
    setShown(PAGE)
  }

  useEffect(() => { localStorage.setItem('wv2_view', view) }, [view])

  const { visible, guessed } = useMemo(() => {
    const exact = filterLibrary(titles, filter)
    // Probably a typo: the closest names instead of an empty screen.
    return exact.length || !filter.q ? { visible: exact, guessed: false } : { visible: closestInLibrary(titles, filter), guessed: true }
  }, [titles, filter.q, filter.kind, filter.status, filter.genre, filter.minRating, filter.sort]) // eslint-disable-line react-hooks/exhaustive-deps
  const kindScoped = useMemo(() => titles.filter((t) => kindMatches(t.kind, filter.kind)), [titles, filter.kind])
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: kindScoped.length, new: 0 }
    for (const t of kindScoped) {
      c[t.status] = (c[t.status] ?? 0) + 1
      if (t.hasNew) c.new++
    }
    return c
  }, [kindScoped])
  const genres = useMemo(() => genresOf(titles).slice(0, 30), [titles])

  // Render progressively: hundreds of posters at once is a slow first paint.
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el || shown >= visible.length) return
    const io = new IntersectionObserver((es) => es[0].isIntersecting && setShown((n) => n + PAGE), { rootMargin: '800px' })
    io.observe(el)
    return () => io.disconnect()
    // Watched anew after each batch: it only reports changes, and a fast scroll can land on the end again.
  }, [visible.length, shown])

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const endSelect = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const ids = [...selected]
  const sort = (
    <select className="input w-auto py-2 text-xs" value={filter.sort} onChange={(e) => set('sort', e.target.value)} aria-label="Sort">
      {SORTS.map((s) => (
        <option key={s.value} value={s.value}>
          {s.label}
        </option>
      ))}
    </select>
  )
  const activeFilters = (filter.genre ? 1 : 0) + (filter.minRating ? 1 : 0)

  return (
    <div className="px-4 pt-6 md:px-8 lg:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-medium md:text-4xl">Library</h1>
          <p className="mt-1 text-sm text-ink-3">
            {visible.length === titles.length ? '' : `${visible.length.toLocaleString()} of `}{plural(titles.length, 'title')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'grid', label: <LayoutGrid className="size-4" aria-label="Grid" /> },
              { value: 'list', label: <List className="size-4" aria-label="List" /> },
            ]}
          />
          <button className={cn('btn-ghost btn-sm py-2', selecting && 'border-accent text-accent-ink')} onClick={() => (selecting ? endSelect() : requestEdit() && setSelecting(true))}>
            <CheckSquare className="size-4" /> {selecting ? 'Done' : 'Select'}
          </button>
        </div>
      </div>

      {/* toolbar */}
      <div className="glass sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-30 -mx-4 mt-5 space-y-3 border-b border-line px-4 py-3 md:-mx-8 md:px-8 lg:top-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
            <input className="input pl-9" placeholder="Filter by title, genre, tag, note…" aria-label="Filter your library" enterKeyHint="search" value={filter.q} onChange={(e) => set('q', e.target.value)} />
            {filter.q && (
              <button className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-ink-3 hover:text-ink" onClick={() => set('q', '')} aria-label="Clear">
                <X className="size-4" />
              </button>
            )}
          </div>
          <Segmented
            value={filter.kind}
            onChange={(v) => set('kind', v)}
            options={[
              { value: 'all', label: 'All' },
              { value: 'series', label: 'Series' },
              { value: 'movie', label: 'Movies' },
              { value: 'anime', label: 'Anime' },
            ]}
          />
          {/* On phones the sort moves in with the filters: this bar stays on screen, so it has to be short. */}
          <div className="hidden sm:block">{sort}</div>
          <button className={cn('btn-ghost btn-sm py-2', activeFilters > 0 && 'border-accent text-accent-ink')} onClick={() => setShowFilters((x) => !x)} aria-expanded={showFilters}>
            <SlidersHorizontal className="size-4" /> <span className="max-[359px]:sr-only">Filters</span>{activeFilters ? ` · ${activeFilters}` : ''}
          </button>
        </div>
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
          <button className="chip" data-active={filter.status === 'all'} onClick={() => set('status', 'all')}>
            All <span className="text-ink-3">{counts.all.toLocaleString()}</span>
          </button>
          {counts.new > 0 && (
            <button className="chip" data-active={filter.status === 'new'} onClick={() => set('status', 'new')}>
              <span className="size-1.5 rounded-full bg-accent" /> New episodes <span className="text-ink-3">{counts.new.toLocaleString()}</span>
            </button>
          )}
          {STATUSES.map((s) => (
            <button key={s} className="chip" data-active={filter.status === s} onClick={() => set('status', s)}>
              <span className={cn('size-1.5 rounded-full', STATUS_TONE[s].dot)} /> {STATUS_LABEL[s]} <span className="text-ink-3">{(counts[s] ?? 0).toLocaleString()}</span>
            </button>
          ))}
        </div>
        {showFilters && (
          <div className="flex animate-pop flex-wrap items-center gap-3 pb-1">
            <div className="sm:hidden">{sort}</div>
            <select className="input w-auto py-2 text-xs" value={filter.genre} onChange={(e) => set('genre', e.target.value)} aria-label="Genre">
              <option value="">Any genre</option>
              {genres.map((g) => (
                <option key={g.genre} value={g.genre}>
                  {g.genre} ({g.count})
                </option>
              ))}
            </select>
            <select className="input w-auto py-2 text-xs" value={String(filter.minRating)} onChange={(e) => set('rating', e.target.value)} aria-label="Rating">
              <option value="0">Any rating</option>
              <option value="5">★★★★★ only</option>
              <option value="4">★★★★ and up</option>
              <option value="3">★★★ and up</option>
            </select>
            {activeFilters > 0 && (
              <button className="btn-quiet btn-sm" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      {guessed && visible.length > 0 && (
        <p className="mt-6 text-sm text-ink-3" role="status">
          Nothing matches “{filter.q.trim()}”. Showing the closest names.{' '}
          <button className="py-1 font-medium text-accent-ink" onClick={() => openSearch(filter.q)}>
            Search the catalogue
          </button>
        </p>
      )}
      {!visible.length ? (
        titles.length ? (
          <Empty icon={<Search className="size-7" />} title="Nothing matches">
            Try a different filter, or{' '}
            <button className="font-medium text-accent-ink" onClick={() => openSearch(filter.q)}>
              search the catalogue
            </button>
            .
          </Empty>
        ) : (
          <Empty icon={<Search className="size-7" />} title="No titles yet" action={<button className="btn-primary" onClick={() => openSearch()}>Add your first title</button>} />
        )
      ) : view === 'grid' ? (
        <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 min-[360px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 md:gap-x-4 lg:grid-cols-5 xl:grid-cols-7 2xl:grid-cols-8">
          {visible.slice(0, shown).map((t, i) => (
            <TitleCard key={t.id} title={t} eager={i < 14} selectable={selecting} selected={selected.has(t.id)} onSelect={toggle} />
          ))}
        </div>
      ) : (
        <div className="mt-4 divide-y divide-line">
          {visible.slice(0, shown).map((t) => (
            <ListRow key={t.id} title={t} selecting={selecting} selected={selected.has(t.id)} onSelect={toggle} />
          ))}
        </div>
      )}
      <div ref={sentinel} className="h-4" />

      {selecting && (
        <div className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 lg:bottom-6 lg:pl-60">
          <div className="flex animate-rise flex-wrap items-center gap-2 rounded-2xl border border-line-strong bg-surface-2 p-2 pl-4 shadow-xl shadow-black/25">
            <span className="text-sm font-medium">{selected.size.toLocaleString()} selected</span>
            <button className="btn-quiet btn-sm" onClick={() => setSelected(new Set(visible.map((t) => t.id)))}>
              All {visible.length.toLocaleString()}
            </button>
            <StatusMenu
              onPick={(s: Status) => ids.length && bulk.mutate({ ids, action: 'status', value: s }, { onSuccess: endSelect })}
              trigger={({ open, toggle }) => (
                <button className="btn-ghost btn-sm" disabled={!ids.length} onClick={toggle} aria-expanded={open}>
                  Set status
                </button>
              )}
            />
            <button
              className="btn-ghost btn-sm"
              disabled={!ids.length}
              onClick={() => {
                const tag = prompt('Tag to add to the selected titles:')?.trim()
                if (tag) bulk.mutate({ ids, action: 'addTag', value: tag }, { onSuccess: endSelect })
              }}
            >
              <Tag className="size-3.5" /> Tag
            </button>
            <button
              className="btn-ghost btn-sm text-dropped"
              disabled={!ids.length}
              onClick={() => confirm(`Remove ${plural(ids.length, 'title')} from your vault?`) && bulk.mutate({ ids, action: 'delete' }, { onSuccess: endSelect })}
            >
              <Trash2 className="size-3.5" /> Remove
            </button>
            <button className="icon-btn size-8" onClick={endSelect} aria-label="Cancel selection">
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function ListRow({ title: t, selecting, selected, onSelect }: { title: Title; selecting: boolean; selected: boolean; onSelect: (id: string) => void }) {
  const body = (
    <>
      {selecting && (
        <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md border', selected ? 'border-accent bg-accent text-on-accent' : 'border-line-strong')}>
          {selected && <Check className="size-3.5" strokeWidth={3} />}
        </span>
      )}
      <Poster src={t.poster} title={t.title} size="w185" className="w-11 shrink-0" rounded="rounded-lg" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium" title={t.title}>{t.title}</span>
          {t.hasNew && <span className="shrink-0 rounded-md bg-selected px-1.5 py-0.5 text-[11px] font-medium">New</span>}
        </div>
        <div className="truncate text-xs text-ink-3">
          <span className={cn('mr-1.5 inline-block size-2 rounded-full sm:hidden', STATUS_TONE[t.status].dot)} role="img" aria-label={STATUS_LABEL[t.status]} />
          {[t.year, KIND_LABEL[t.kind], ...t.genres.slice(0, 2)].filter(Boolean).join(' · ')}
        </div>
      </div>
      <div className="hidden w-40 shrink-0 sm:block">
        {isEpisodic(t.kind) ? (
          <>
            <div className="mb-1 truncate text-[11px] text-ink-3">
              {titleSubline(t)} · {watchedCount(t)}/{totalCount(t) || '?'}
            </div>
            <EpisodeStrip title={t} max={24} className="h-1.5" />
          </>
        ) : null}
      </div>
      <div className="hidden md:block">
        <Stars value={t.rating} readOnly size="size-3.5" />
      </div>
      <div className="hidden w-28 shrink-0 sm:block">
        <StatusBadge status={t.status} />
      </div>
    </>
  )
  const cls = 'flex items-center gap-4 rounded-xl px-2 py-2.5 text-left transition hover:bg-hover w-full'
  return selecting ? (
    <button className={cn(cls, selected && 'bg-accent/10')} onClick={() => onSelect(t.id)} aria-pressed={selected}>
      {body}
    </button>
  ) : (
    <Link to={`/title/${t.id}`} className={cls}>
      {body}
    </Link>
  )
}
