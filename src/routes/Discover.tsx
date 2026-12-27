import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { Title } from '@shared/types'
import { CandidateCard, useOwned } from '@/components/Cards'
import { useToast } from '@/components/Toast'
import { useUnlock } from '@/components/Unlock'
import { Rail } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
import { ago } from '@/lib/format'
import { useEditor, useTitles } from '@/lib/queries'

const FOCUS = [
  { value: 'any', label: 'Anything' },
  { value: 'movie', label: 'Movies' },
  { value: 'series', label: 'Series' },
  { value: 'anime', label: 'Anime' },
  { value: 'hidden', label: 'Hidden gems' },
]

function AiPicks() {
  const qc = useQueryClient()
  const toast = useToast()
  const editor = useEditor()
  const { requestEdit } = useUnlock()
  const q = useQuery({ queryKey: ['discover'], queryFn: api.discover, staleTime: Infinity })
  const [focus, setFocus] = useState('any')
  const [phase, setPhase] = useState<'idle' | 'thinking' | 'artwork'>('idle')

  async function generate() {
    if (!requestEdit()) return
    setPhase('thinking')
    try {
      let state = await api.generatePicks(focus)
      qc.setQueryData(['discover'], state)
      setPhase('artwork')
      // Resolution runs in batches that each fit the function time limit.
      for (let i = 0; i < 5 && state.picks.some((p) => !p.resolved); i++) {
        state = await api.resolvePicks()
        qc.setQueryData(['discover'], state)
      }
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not get recommendations', { tone: 'error' })
    } finally {
      setPhase('idle')
    }
  }

  const picks = q.data?.picks ?? []
  return (
    <section className="px-4 md:px-8">
      <div className="rounded-2xl border border-line bg-surface p-5 md:p-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-sm text-ink-3">Picked for you</div>
            <h2 className="mt-1 font-display text-2xl font-medium md:text-3xl">What should I watch next?</h2>
            <p className="mt-1 max-w-xl text-sm text-ink-2">
              AI suggestions built from your star ratings — 5★ titles count most, and anything you rated low is steered away from.
              {q.data?.generatedAt && <span className="text-ink-3"> Last picked {ago(q.data.generatedAt)}{q.data.provider ? ` by ${q.data.provider}` : ''}.</span>}
            </p>
          </div>
          <button className="btn-primary" onClick={generate} disabled={phase !== 'idle'}>
            {phase !== 'idle' && <Loader2 className="size-4 animate-spin" />}
            {phase === 'thinking' ? 'Thinking…' : phase === 'artwork' ? 'Finding artwork…' : picks.length ? 'New picks' : 'Get picks'}
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {FOCUS.map((f) => (
            <button key={f.value} className="chip" data-active={focus === f.value} aria-pressed={focus === f.value} onClick={() => setFocus(f.value)}>
              {f.label}
            </button>
          ))}
        </div>

        {picks.length > 0 ? (
          <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {picks.map((p) => (
              <CandidateCard key={`${p.title}-${p.year}`} candidate={p} />
            ))}
          </div>
        ) : (
          phase === 'idle' && !q.isLoading && (
            <p className="mt-6 text-sm text-ink-3">
              {editor ? 'Rate a few titles you loved, then ask for picks.' : 'Unlock editing to ask for picks.'}
            </p>
          )
        )}
      </div>
    </section>
  )
}

function BecauseYouLoved({ t }: { t: Title }) {
  const owned = useOwned()
  const q = useQuery({ queryKey: ['similar', t.tmdbType, t.tmdbId, t.anilistId], queryFn: () => api.similar(t), staleTime: 60 * 60_000 })
  const fresh = (q.data ?? []).filter((c) => !owned(c))
  if (!q.isLoading && !fresh.length) return null
  return (
    <Rail
      title={`Because you loved ${t.title}`}
    >
      {q.isLoading
        ? Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-[2/3] w-36 shrink-0 rounded-xl" />)
        : fresh.map((c) => <CandidateCard key={`${c.source}${c.tmdbId}${c.anilistId}`} candidate={c} className="w-36 shrink-0 snap-start md:w-40" />)}
    </Rail>
  )
}

export default function Discover() {
  const { data: titles = [] } = useTitles()
  const trending = useQuery({ queryKey: ['trending'], queryFn: api.trending, staleTime: 3 * 60 * 60_000 })

  // Seeds for "because you loved": recent 5★ first, then 4★, from titles with catalogue ids.
  const seeds = useMemo(() => {
    const withIds = titles.filter((t) => t.tmdbId || t.anilistId)
    const pick = (n: number) => withIds.filter((t) => t.rating === n).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    const pool = [...pick(5), ...pick(4)]
    const fallback = withIds.filter((t) => t.status === 'completed').sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    return (pool.length ? pool : fallback).slice(0, 3)
  }, [titles])

  const skeletons = Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-[2/3] w-36 shrink-0 rounded-xl md:w-40" />)

  return (
    <div className="space-y-12 pt-6 lg:pt-10">
      <div className="px-4 md:px-8">
        <h1 className="font-display text-3xl font-medium md:text-4xl">Discover</h1>
      </div>
      <AiPicks />
      {seeds.map((t) => (
        <BecauseYouLoved key={t.id} t={t} />
      ))}
      {trending.isLoading && <Rail title="Trending this week">{skeletons}</Rail>}
      {trending.isError && (
        <p className="px-4 text-sm text-ink-3 md:px-8" role="alert">
          Couldn't load what's trending.{' '}
          <button className="font-medium text-accent-ink" onClick={() => void trending.refetch()}>
            Try again
          </button>
        </p>
      )}
      {trending.data && trending.data.tmdb.length > 0 && (
        <Rail title="Trending this week">
          {trending.data.tmdb.map((c) => (
            <CandidateCard key={`t${c.tmdbType}${c.tmdbId}`} candidate={c} className="w-36 shrink-0 snap-start md:w-40" />
          ))}
        </Rail>
      )}
      {trending.data && trending.data.anime.length > 0 && (
        <Rail title="Trending anime">
          {trending.data.anime.map((c) => (
            <CandidateCard key={`a${c.anilistId}`} candidate={c} className="w-36 shrink-0 snap-start md:w-40" />
          ))}
        </Rail>
      )}
    </div>
  )
}
