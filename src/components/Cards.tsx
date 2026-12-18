import { memo, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, ChevronDown, Loader2, Plus, Star } from 'lucide-react'
import type { Candidate, Title } from '@shared/types'
import { episodeLabel, isEpisodic, nextUp, progress, titleKey, unwatchedAired } from '@shared/progress'
import { KIND_LABEL, STATUS_TONE } from '@/lib/format'
import { useTitleActions } from '@/lib/actions'
import { useAddTitle, useTitles } from '@/lib/queries'
import { useUnlock } from './Unlock'
import { Poster } from './Poster'
import { ProgressBar, StatusMenu } from './ui'
import { cn } from '@/lib/cn'

export function titleSubline(t: Title): string {
  const n = nextUp(t)
  if (t.status === 'completed') return t.hasNew ? `${unwatchedAired(t)} new` : 'Completed'
  if (isEpisodic(t.kind) && n && (t.status === 'watching' || t.status === 'on-hold')) return `Next: ${episodeLabel(n)}`
  return [t.year, KIND_LABEL[t.kind]].filter(Boolean).join(' · ')
}

/** A tracked title. Tap opens it; the +1 button logs the next episode. */
export const TitleCard = memo(function TitleCard({
  title: t,
  className,
  selectable,
  selected,
  onSelect,
  eager,
}: {
  title: Title
  className?: string
  selectable?: boolean
  selected?: boolean
  onSelect?: (id: string) => void
  eager?: boolean
}) {
  const { watchNext } = useTitleActions()
  const p = progress(t)
  const episodic = isEpisodic(t.kind)
  const canBump = episodic && t.status !== 'completed' && t.status !== 'dropped' && nextUp(t) !== null && t.status !== 'plan-to-watch'
  const inner = (
    <>
      <div className="relative">
        <Poster src={t.poster} title={t.title} kind={t.kind} eager={eager} className="shadow-lg shadow-black/30 ring-1 ring-white/5 transition duration-300 group-hover:-translate-y-1 group-hover:shadow-2xl group-hover:ring-white/15" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 rounded-b-xl bg-gradient-to-t from-black/80 to-transparent" />
        <span className={cn('absolute top-2 left-2 size-2.5 rounded-full ring-2 ring-black/40', STATUS_TONE[t.status].dot)} title={t.status} />
        {t.hasNew && (
          <span className="absolute top-1.5 right-1.5 rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold tracking-wide text-white shadow-lg">NEW</span>
        )}
        {t.rating > 0 && (
          <span className="absolute bottom-2.5 left-2 flex items-center gap-0.5 text-[11px] font-semibold text-white">
            <Star className="size-3 fill-star text-star" />
            {t.rating}
          </span>
        )}
        {episodic && p > 0 && p < 1 && <ProgressBar value={p} className="absolute inset-x-2 bottom-1.5 h-[3px]" />}
        {canBump && !selectable && (
          <button
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              watchNext(t)
            }}
            className="absolute right-2 bottom-3 flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-black opacity-100 shadow-lg transition hover:bg-white md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
            aria-label={`Watched next episode of ${t.title}`}
          >
            <Plus className="size-3" strokeWidth={3} /> EP
          </button>
        )}
        {selectable && (
          <span
            className={cn(
              'absolute inset-0 flex items-start justify-end rounded-xl p-2 transition',
              selected ? 'bg-accent/30 ring-2 ring-accent' : 'bg-black/10',
            )}
          >
            <span className={cn('flex size-6 items-center justify-center rounded-full border-2', selected ? 'border-accent bg-accent' : 'border-white/70 bg-black/30')}>
              {selected && <Check className="size-3.5 text-white" strokeWidth={3} />}
            </span>
          </span>
        )}
      </div>
      <div className="mt-2.5 px-0.5">
        <div className="truncate text-sm font-semibold">{t.title}</div>
        <div className="mt-0.5 truncate text-xs text-ink-3">{titleSubline(t)}</div>
      </div>
    </>
  )
  if (selectable) {
    return (
      <button type="button" className={cn('group block text-left', className)} onClick={() => onSelect?.(t.id)} aria-pressed={selected}>
        {inner}
      </button>
    )
  }
  return (
    <Link to={`/title/${t.id}`} className={cn('group block', className)}>
      {inner}
    </Link>
  )
})

/** Finds the tracked title a catalogue candidate corresponds to, if any. */
export function useOwned() {
  const { data } = useTitles()
  return useMemo(() => {
    const byTmdb = new Map<string, Title>()
    const byAni = new Map<number, Title>()
    const byKey = new Map<string, Title>()
    for (const t of data ?? []) {
      if (t.tmdbId) byTmdb.set(`${t.tmdbType}:${t.tmdbId}`, t)
      if (t.anilistId) byAni.set(t.anilistId, t)
      byKey.set(titleKey(t.title), t)
    }
    return (c: Pick<Candidate, 'tmdbId' | 'tmdbType' | 'anilistId' | 'title'>) =>
      (c.tmdbId ? byTmdb.get(`${c.tmdbType}:${c.tmdbId}`) : undefined) ?? (c.anilistId ? byAni.get(c.anilistId) : undefined) ?? byKey.get(titleKey(c.title))
  }, [data])
}

export function previewPath(c: Candidate) {
  const p = new URLSearchParams()
  if (c.tmdbId) p.set('tmdbId', String(c.tmdbId))
  if (c.tmdbType) p.set('tmdbType', c.tmdbType)
  if (c.anilistId) p.set('anilistId', String(c.anilistId))
  if (c.tvmazeId) p.set('tvmazeId', String(c.tvmazeId))
  p.set('kind', c.kind)
  p.set('title', c.title)
  return `/preview?${p}`
}

/** Add button with a status choice. Plain click adds to "Plan to watch". */
export function AddButton({ candidate, compact }: { candidate: Candidate; compact?: boolean }) {
  const add = useAddTitle()
  const owned = useOwned()(candidate)
  const { requestEdit } = useUnlock()
  const navigate = useNavigate()
  if (owned) {
    return (
      <button className={cn('btn-ghost', compact && 'btn-sm')} onClick={() => navigate(`/title/${owned.id}`)}>
        <Check className="size-3.5 text-completed" /> In vault
      </button>
    )
  }
  const doAdd = (status: Title['status']) => {
    if (!requestEdit()) return
    add.mutate({ candidate, status })
  }
  return (
    <div className="inline-flex">
      <button className={cn('btn-primary rounded-r-none pr-3', compact && 'btn-sm')} disabled={add.isPending} onClick={() => doAdd('plan-to-watch')}>
        {add.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" strokeWidth={3} />} Add
      </button>
      <StatusMenu
        align="right"
        onPick={doAdd}
        trigger={({ toggle }) => (
          <button className={cn('btn-primary rounded-l-none border-l border-white/20 px-2', compact && 'btn-sm px-1.5')} disabled={add.isPending} onClick={toggle} aria-label="Add with status">
            <ChevronDown className="size-3.5" />
          </button>
        )}
      />
    </div>
  )
}

/** A title you could add: search results, AI picks, trending. */
export function CandidateCard({ candidate: c, className }: { candidate: Candidate; className?: string }) {
  const owned = useOwned()(c)
  return (
    <div className={cn('group block', className)}>
      <Link to={owned ? `/title/${owned.id}` : previewPath(c)} className="relative block">
        <Poster src={c.poster} title={c.title} kind={c.kind} className="shadow-lg shadow-black/30 ring-1 ring-white/5 transition duration-300 group-hover:-translate-y-1 group-hover:ring-white/15" />
        {c.score && (
          <span className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
            <Star className="size-3 fill-star text-star" /> {c.score.toFixed(1)}
          </span>
        )}
        {owned && (
          <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-completed text-black shadow-lg" title="In your vault">
            <Check className="size-3.5" strokeWidth={3} />
          </span>
        )}
      </Link>
      <div className="mt-2.5 px-0.5">
        <div className="truncate text-sm font-semibold">{c.title}</div>
        <div className="mt-0.5 truncate text-xs text-ink-3">{[c.year, KIND_LABEL[c.kind]].filter(Boolean).join(' · ')}</div>
        {c.reason && <p className="mt-1.5 line-clamp-3 text-xs text-ink-2 italic">{c.reason}</p>}
        <div className="mt-2.5">
          <AddButton candidate={c} compact />
        </div>
      </div>
    </div>
  )
}
