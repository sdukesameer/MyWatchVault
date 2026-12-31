import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft, CalendarClock, Check, ChevronDown, Clock, ExternalLink, Link2, Loader2, MoreHorizontal, Plus, RefreshCw, RotateCcw, Search, Star, Trash2, X,
} from 'lucide-react'
import type { Candidate, Season, Title } from '@shared/types'
import { MAX_EPISODES } from '@shared/normalize'
import { airedIn, episodeLabel, isEpisodic, markAllWatched, nextUp, seasonTag, setWatched, totalCount, watchedCount } from '@shared/progress'
import { Backdrop, Poster } from '@/components/Poster'
import { CandidateCard } from '@/components/Cards'
import { EpisodeStrip, MenuItem, Popover, Rail, Sheet, StatusMenu, Stars } from '@/components/ui'
import { useToast } from '@/components/Toast'
import { useTitleActions } from '@/lib/actions'
import { ApiError, api } from '@/lib/api'
import { KIND_LABEL, STATUS_LABEL, STATUS_TONE, airTime, countdown, plural, relativeDay } from '@/lib/format'
import { useDeleteTitle, useEditor, useRematch, useTitle } from '@/lib/queries'
import { minutesWatched } from '@/lib/select'
import { usePageTitle } from '@/lib/scroll'
import { useSync } from '@/lib/sync'
import { cn } from '@/lib/cn'

const now = () => new Date().toISOString()

export function Header({ art, children, poster }: { art: { backdrop: string | null; poster: string | null; title: string }; poster: ReactNode; children: ReactNode }) {
  const navigate = useNavigate()
  // The router numbers its history entries. At 0 this is the first screen of the visit (a notification or a
  // shared link), so there is nothing to go back to.
  const first = !window.history.state?.idx
  return (
    <section className="relative isolate">
      <Backdrop src={art.backdrop} fallback={art.poster} title={art.title} className="h-[380px] md:h-[460px]" />
      <div className="absolute inset-x-0 top-0 h-[380px] bg-gradient-to-t from-bg via-bg/60 to-bg/20 md:h-[460px]" />
      <div className="relative px-4 pt-[calc(4rem+env(safe-area-inset-top))] md:px-8 lg:pt-8">
        <button onClick={() => (first ? navigate('/library') : navigate(-1))} className="btn-ghost btn-sm mb-6 py-2">
          <ArrowLeft className="size-4" /> {first ? 'Library' : 'Back'}
        </button>
        <div className="flex flex-col gap-6 pt-14 md:flex-row md:items-end md:gap-8 md:pt-40 lg:pt-36">
          <div className="w-36 shrink-0 md:w-52">{poster}</div>
          <div className="min-w-0 flex-1 animate-rise">{children}</div>
        </div>
      </div>
    </section>
  )
}

export function MetaRow({ c, runtime, airStatus }: { c: Pick<Candidate, 'year' | 'kind' | 'score' | 'genres'>; runtime?: number | null; airStatus?: string | null }) {
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
        {c.year && <span>{c.year}</span>}
        <span>{KIND_LABEL[c.kind]}</span>
        {runtime ? <span>{runtime >= 60 ? `${Math.floor(runtime / 60)}h ${runtime % 60}m` : `${runtime}m`}{isEpisodic(c.kind) ? ' / ep' : ''}</span> : null}
        {c.score && (
          <span className="flex items-center gap-1">
            <Star className="size-3.5 fill-current" /> {c.score.toFixed(1)}
          </span>
        )}
        {airStatus && <span className="rounded-md border border-line px-1.5 py-0.5 text-xs">{airStatus}</span>}
      </div>
      {c.genres.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {c.genres.map((g) => (
            <Link key={g} to={`/library?genre=${encodeURIComponent(g)}`} className="chip py-1">
              {g}
            </Link>
          ))}
        </div>
      )}
    </>
  )
}

export function SimilarRail({ c }: { c: Pick<Candidate, 'tmdbId' | 'tmdbType' | 'anilistId' | 'tvmazeId' | 'kind'> }) {
  const enabled = Boolean(c.tmdbId || c.anilistId)
  const q = useQuery({ queryKey: ['similar', c.tmdbType, c.tmdbId, c.anilistId], queryFn: () => api.similar(c), enabled, staleTime: 60 * 60_000 })
  if (!enabled || (!q.isLoading && !q.data?.length)) return null
  return (
    <Rail title="More like this" className="mt-12">
      {q.isLoading
        ? Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-[2/3] w-36 shrink-0 rounded-xl" />)
        : q.data!.map((s) => <CandidateCard key={`${s.source}${s.tmdbId}${s.anilistId}`} candidate={s} className="w-36 shrink-0 snap-start md:w-40" />)}
    </Rail>
  )
}

/** Above this many episodes in a season, the grid shows one block at a time. */
const BLOCK = 100

function SeasonTracker({ t }: { t: Title }) {
  const { patch } = useTitleActions()
  const seasons = [...t.seasons].sort((a, b) => a.number - b.number)
  const current = nextUp(t)?.season ?? seasons[seasons.length - 1]?.number ?? 1
  const [active, setActive] = useState(current)
  const [picked, setPicked] = useState<number | null>(null)
  // Season 21 of 24 starts off screen; bring it into view without moving the page.
  const showActive = useCallback((el: HTMLButtonElement | null) => {
    const row = el?.parentElement
    if (el && row) row.scrollLeft = el.offsetLeft - (row.clientWidth - el.clientWidth) / 2
  }, [])
  const s = seasons.find((x) => x.number === active) ?? seasons[0]
  if (!s) return null

  const aired = airedIn(s)
  const count = Math.max(s.total, aired, s.watched)
  const blocks = Math.ceil(count / BLOCK)
  const block = Math.min(picked ?? Math.floor(s.watched / BLOCK), Math.max(0, blocks - 1))
  const mark = (n: number) => {
    setPicked(block)
    patch(t, setWatched(t, s.number, n === s.watched ? n - 1 : n, now()))
  }
  const editSeasons = (next: Season[]) => patch(t, { seasons: next })

  return (
    <section className="card p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-title">Episodes</h2>
        <div className="text-xs text-ink-3">
          {watchedCount(t)} of {totalCount(t) || '?'} watched
        </div>
      </div>
      {seasons.length > 1 && (
        <div className="no-scrollbar relative -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1">
          {seasons.map((x) => {
            const done = x.total > 0 && x.watched >= x.total
            return (
              <button key={x.number} ref={x.number === current ? showActive : undefined} onClick={() => (setActive(x.number), setPicked(null))} aria-pressed={x.number === s.number} className="chip shrink-0 flex-col items-start gap-1 px-3 py-2" data-active={x.number === s.number}>
                <span className="flex items-center gap-1">
                  {seasonTag(x.number)} {done && <Check className="size-3 text-completed" strokeWidth={3} />}
                </span>
                <span className="h-0.5 w-10 overflow-hidden rounded bg-track">
                  <span className="block h-full bg-accent" style={{ width: `${x.total ? (x.watched / x.total) * 100 : 0}%` }} />
                </span>
              </button>
            )
          })}
        </div>
      )}

      {blocks > 1 && (
        <select className="input mb-4 w-auto py-2 text-xs" value={block} onChange={(e) => setPicked(Number(e.target.value))} aria-label="Episode range">
          {Array.from({ length: blocks }, (_, b) => (
            <option key={b} value={b}>
              Episodes {b * BLOCK + 1}–{Math.min(count, (b + 1) * BLOCK)}
            </option>
          ))}
        </select>
      )}
      {count > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5">
          {Array.from({ length: Math.min(BLOCK, count - block * BLOCK) }, (_, i) => block * BLOCK + i + 1).map((n) => {
            const watched = n <= s.watched
            const out = n <= aired || !s.total
            return (
              <button
                key={n}
                onClick={() => mark(n)}
                aria-pressed={watched}
                aria-label={`Episode ${n}`}
                title={!out ? 'Not aired yet' : watched ? `Unmark episode ${n}` : `Mark up to episode ${n} watched`}
                className={cn(
                  'flex h-10 items-center justify-center rounded-lg text-xs font-medium tabular-nums transition active:scale-95',
                  watched
                    ? 'bg-accent text-on-accent'
                    : out
                      ? 'border border-line bg-surface-2 text-ink-2 hover:border-accent hover:text-ink'
                      : 'border border-dashed border-line text-ink-3',
                )}
              >
                {n}
              </button>
            )
          })}
        </div>
      ) : (
        <p className="text-sm text-ink-3">The episode count isn't known yet. Set it below, or sync to fetch it.</p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className="btn-ghost btn-sm" onClick={() => patch(t, setWatched(t, s.number, s.total || aired || s.watched + 1, now()))}>
          <Check className="size-3.5" /> Season {s.number} watched
        </button>
        {s.watched > 0 && (
          <button className="btn-quiet btn-sm" onClick={() => patch(t, setWatched(t, s.number, 0, now()))}>
            <RotateCcw className="size-3.5" /> Reset season
          </button>
        )}
        <label className="ml-auto flex items-center gap-2 text-xs text-ink-3">
          Episodes
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_EPISODES}
            className="input w-20 py-1.5 text-xs"
            defaultValue={s.total || ''}
            key={`${t.id}-${s.number}-${s.total}`}
            onBlur={(e) => {
              const total = Math.min(MAX_EPISODES, Math.max(0, Math.floor(Number(e.target.value) || 0)))
              if (total !== s.total) editSeasons(t.seasons.map((x) => (x.number === s.number ? { ...x, total, watched: total ? Math.min(x.watched, total) : x.watched, aired: undefined } : x)))
            }}
          />
        </label>
        <button
          className="btn-quiet btn-sm"
          onClick={() => editSeasons([...t.seasons, { number: (seasons[seasons.length - 1]?.number ?? 0) + 1, watched: 0, total: 0 }])}
        >
          <Plus className="size-3.5" /> Season
        </button>
      </div>
    </section>
  )
}

function Notes({ t }: { t: Title }) {
  const { patch } = useTitleActions()
  const editor = useEditor()
  const [tag, setTag] = useState('')
  return (
    <section className="card space-y-4 p-4 md:p-5">
      {(editor || t.notes) && (
      <div>
        <label className="label" htmlFor="notes">
          Notes
        </label>
        <textarea
          id="notes"
          key={t.id}
          defaultValue={t.notes}
          readOnly={!editor}
          placeholder={editor ? 'Where you left off, thoughts, who recommended it…' : 'No notes'}
          rows={3}
          className="input resize-y"
          onBlur={(e) => e.target.value !== t.notes && patch(t, { notes: e.target.value })}
        />
      </div>
      )}
      <div>
        <span className="label">Tags</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {t.tags.map((x) => (
            <span key={x} className="chip py-1">
              #{x}
              {editor && (
                <button className="-my-1.5 -mr-2 p-1.5" onClick={() => patch(t, { tags: t.tags.filter((y) => y !== x) })} aria-label={`Remove tag ${x}`}>
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
          {editor && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (tag.trim()) patch(t, { tags: [...t.tags, tag.trim()] })
                setTag('')
              }}
            >
              <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="+ tag" aria-label="Add a tag" maxLength={30} enterKeyHint="done" autoCapitalize="none" className="w-24 rounded-full border border-dashed border-line bg-transparent px-3 py-1 text-xs outline-none focus:border-accent" />
            </form>
          )}
        </div>
      </div>
    </section>
  )
}

/** Search the catalogue and re-link this title to the right show. */
function FixMatch({ t, open, onClose }: { t: Title; open: boolean; onClose: () => void }) {
  const [q, setQ] = useState(t.title)
  const [term, setTerm] = useState(t.title)
  const rematch = useRematch()
  const toast = useToast()
  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 350)
    return () => clearTimeout(id)
  }, [q])
  const results = useQuery({
    queryKey: ['catalog-search', term],
    queryFn: ({ signal }) => api.search(term, signal),
    enabled: open && term.length >= 2,
    staleTime: (x) => (x.state.data?.length ? 10 * 60_000 : 0),
  })

  async function pick(c: Candidate) {
    try {
      const next = await rematch.mutateAsync({ id: t.id, candidate: c })
      toast(`Linked to “${next.title}” and kept your progress`, { tone: 'success' })
      onClose()
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not change the match', { tone: 'error' })
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Fix match">
      <div className="space-y-3 p-5">
        <p className="text-sm text-ink-3">Pick the right show. Its name, artwork and episode list replace the current ones; your status, rating, notes, tags and watched episodes stay.</p>
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
          <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the catalogue…" aria-label="Search the catalogue" />
        </label>
      </div>
      <div className="min-h-40 flex-1 overflow-y-auto overscroll-contain border-t border-line">
        {results.isFetching && !results.data && (
          <div className="flex justify-center p-8 text-ink-3"><Loader2 className="size-5 animate-spin" /></div>
        )}
        {results.data?.length === 0 && <p className="p-8 text-center text-sm text-ink-3">Nothing found. Try fewer words.</p>}
        {results.isError && <p className="p-8 text-center text-sm text-ink-3">The catalogue didn't answer — try again in a moment.</p>}
        <ul className="divide-y divide-line">
          {results.data?.map((c) => (
            <li key={`${c.source}-${c.tmdbId ?? c.anilistId ?? c.tvmazeId}`}>
              <button
                className="flex w-full items-center gap-3 px-5 py-2.5 text-left transition hover:bg-surface disabled:opacity-50"
                disabled={rematch.isPending}
                onClick={() => void pick(c)}
              >
                <Poster src={c.poster} title={c.title} size="w185" className="w-11 shrink-0" rounded="rounded-md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.title}</span>
                  <span className="block truncate text-xs text-ink-3">{[c.year, KIND_LABEL[c.kind], c.source === 'tmdb' ? 'TMDB' : c.source === 'anilist' ? 'AniList' : 'TVmaze'].filter(Boolean).join(' · ')}</span>
                </span>
                {rematch.isPending && rematch.variables?.candidate === c ? <Loader2 className="size-4 animate-spin text-ink-3" /> : <Link2 className="size-4 text-ink-3" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  )
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="text-ink-3">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  )
}

export default function TitlePage() {
  const { id } = useParams()
  const { data: t, isFetching } = useTitle(id)
  const { watchNext, setStatus, rate, patch, requestEdit } = useTitleActions()
  const del = useDeleteTitle()
  const sync = useSync()
  const navigate = useNavigate()
  const toast = useToast()
  const [refreshing, setRefreshing] = useState(false)
  const [fixing, setFixing] = useState(false)
  const editor = useEditor()

  const minutes = useMemo(() => (t ? minutesWatched(t) : 0), [t])
  usePageTitle(t?.title)

  if (!t) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-ink-3">
        {/* The saved copy can be older than the title a notification opens. */}
        {isFetching ? <Loader2 className="size-6 animate-spin" /> : <div className="text-center">That title isn't in your vault. <Link className="text-accent-ink" to="/library">Back to library</Link></div>}
      </div>
    )
  }

  const episodic = isEpisodic(t.kind)
  const next = nextUp(t)
  const ne = t.nextEpisode

  return (
    <div className="pb-8">
      <Header art={t} poster={<Poster src={t.poster} title={t.title} size="w500" eager className="shadow-xl shadow-black/30 ring-1 ring-line" />}>
        {t.hasNew && <span className="mb-3 inline-flex rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium">New episodes</span>}
        <h1 className="font-display text-3xl leading-tight font-medium text-balance wrap-anywhere md:text-5xl">{t.title}</h1>
        <MetaRow c={t} runtime={t.runtime} airStatus={t.airStatus} />

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <StatusMenu
            value={t.status}
            onPick={(s) => setStatus(t, s)}
            trigger={({ open, toggle }) => (
              <button aria-expanded={open} className={cn('btn-ghost', STATUS_TONE[t.status].text)} onClick={toggle}>
                <span className={cn('size-2 rounded-full', STATUS_TONE[t.status].dot)} />
                {STATUS_LABEL[t.status]}
                <ChevronDown className="size-4 opacity-60" />
              </button>
            )}
          />
          {episodic && next && t.status !== 'completed' && (
            <button className="btn-primary" onClick={() => watchNext(t)}>
              <Plus className="size-4" /> Watched {episodeLabel(next)}
            </button>
          )}
          {!episodic && t.status !== 'completed' && (
            <button className="btn-primary" onClick={() => patch(t, markAllWatched(t, now()))}>
              <Check className="size-4" /> Mark watched
            </button>
          )}
          <div className="rounded-xl border border-line bg-surface/60 px-2 py-1 backdrop-blur">
            <Stars value={t.rating} onChange={(n) => rate(t, n)} />
          </div>
          <Popover
            align="right"
            trigger={({ open, toggle }) => (
              <button aria-expanded={open} className="icon-btn border border-line bg-surface/60 backdrop-blur" onClick={toggle} aria-label="More actions">
                <MoreHorizontal className="size-5" />
              </button>
            )}
          >
            {(close) => (
              <>
                <MenuItem
                  onClick={async () => {
                    close()
                    if (!requestEdit()) return
                    setRefreshing(true)
                    await sync.run({ ids: [t.id] })
                    setRefreshing(false)
                  }}
                >
                  <span className="flex items-center gap-2"><RefreshCw className="size-4" /> Refresh info &amp; artwork</span>
                </MenuItem>
                <MenuItem onClick={() => (close(), requestEdit() && setFixing(true))}>
                  <span className="flex items-center gap-2"><Link2 className="size-4" /> Fix match</span>
                </MenuItem>
                {t.status === 'completed' && (
                  <MenuItem onClick={() => (close(), patch(t, { rewatchCount: t.rewatchCount + 1 }) && toast('Rewatch logged', { tone: 'success' }))}>
                    <span className="flex items-center gap-2"><RotateCcw className="size-4" /> Log a rewatch</span>
                  </MenuItem>
                )}
                {t.hasNew && (
                  <MenuItem onClick={() => (close(), patch(t, { hasNew: false }))}>
                    <span className="flex items-center gap-2"><Check className="size-4" /> Dismiss “new”</span>
                  </MenuItem>
                )}
                <MenuItem
                  danger
                  onClick={() => {
                    close()
                    if (!requestEdit()) return
                    if (confirm(`Remove “${t.title}” from your vault?`)) {
                      del.mutate(t.id)
                      navigate('/library')
                      toast(`Removed “${t.title}”`)
                    }
                  }}
                >
                  <span className="flex items-center gap-2"><Trash2 className="size-4" /> Remove from vault</span>
                </MenuItem>
              </>
            )}
          </Popover>
          {refreshing && <Loader2 className="size-4 animate-spin text-ink-3" />}
        </div>
        {episodic && (
          <div className="mt-5 max-w-md">
            <EpisodeStrip title={t} max={40} className="h-2" />
          </div>
        )}
      </Header>

      <div className="mt-10 grid gap-6 px-4 md:px-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {t.overview && (
            <section>
              <h2 className="section-title mb-2">Overview</h2>
              <p className="max-w-3xl leading-relaxed wrap-anywhere whitespace-pre-line text-ink-2">{t.overview}</p>
            </section>
          )}
          {episodic && <SeasonTracker key={t.id} t={t} />}
          <Notes t={t} />
        </div>
        <aside className="space-y-6">
          {editor && !t.tmdbId && !t.anilistId && !t.tvmazeId && (
            <div className="card space-y-2 p-4 text-sm">
              <div className="font-medium">Not matched to the catalogue</div>
              <p className="text-ink-3">That's why there's no artwork or episode list. Find the right show to fill them in.</p>
              <button className="btn-ghost btn-sm" onClick={() => setFixing(true)}>
                <Link2 className="size-4" /> Fix match
              </button>
            </div>
          )}
          {ne && (
            <div className="card overflow-hidden">
              <div className="border-b border-line px-4 py-3">
                <div className="flex items-center gap-2 text-xs font-medium text-ink-3">
                  <CalendarClock className="size-4" /> {ne.name === 'Release' ? 'Release' : 'Next episode'}
                </div>
                <div className="mt-1 font-display text-2xl font-medium">{countdown(ne.airingAt)}</div>
              </div>
              <div className="px-4 py-3 text-sm">
                <div className="font-medium">
                  {relativeDay(ne.airingAt)} · {airTime(ne)}
                </div>
                {ne.name !== 'Release' && (
                  <div className="text-ink-3">
                    {ne.season ? `Season ${ne.season}, ` : ''}Episode {ne.number}
                    {ne.name && ne.name !== `Episode ${ne.number}` ? ` · “${ne.name}”` : ''}
                  </div>
                )}
              </div>
            </div>
          )}
          <dl className="card divide-y divide-line px-4">
            <InfoRow label="Added">{new Date(t.addedAt).toLocaleDateString()}</InfoRow>
            {t.completedAt && <InfoRow label="Completed">{new Date(t.completedAt).toLocaleDateString()}</InfoRow>}
            {minutes > 0 && (
              <InfoRow label="Time spent">
                <span className="flex items-center gap-1">
                  <Clock className="size-3.5 text-ink-3" /> {minutes >= 120 ? `${Math.round(minutes / 60)} hours` : `${minutes} min`}
                </span>
              </InfoRow>
            )}
            {episodic && <InfoRow label="Seasons">{plural(t.seasons.length, 'season')}</InfoRow>}
            {t.rewatchCount > 0 && <InfoRow label="Rewatched">{plural(t.rewatchCount, 'time')}</InfoRow>}
            <InfoRow label="Links">
              <span className="flex flex-wrap justify-end gap-2">
                {t.tmdbId && <ExtLink href={`https://www.themoviedb.org/${t.tmdbType ?? 'tv'}/${t.tmdbId}`}>TMDB</ExtLink>}
                {t.anilistId && <ExtLink href={`https://anilist.co/anime/${t.anilistId}`}>AniList</ExtLink>}
                {t.malId && <ExtLink href={`https://myanimelist.net/anime/${t.malId}`}>MAL</ExtLink>}
                {t.tvmazeId && <ExtLink href={`https://www.tvmaze.com/shows/${t.tvmazeId}`}>TVmaze</ExtLink>}
                <ExtLink href={`https://www.justwatch.com/search?q=${encodeURIComponent(t.title)}`}>Where to watch</ExtLink>
              </span>
            </InfoRow>
          </dl>
        </aside>
      </div>
      <SimilarRail c={t} />
      {fixing && <FixMatch t={t} open onClose={() => setFixing(false)} />}
    </div>
  )
}

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 py-0.5 text-accent-ink hover:underline">
      {children} <ExternalLink className="size-3" />
    </a>
  )
}
