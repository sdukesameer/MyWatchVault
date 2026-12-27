import { Navigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, Loader2, WifiOff } from 'lucide-react'
import type { Candidate, Kind } from '@shared/types'
import { toKind, toYear } from '@shared/normalize'
import { AddButton, useOwned } from '@/components/Cards'
import { Poster } from '@/components/Poster'
import { Empty } from '@/components/ui'
import { api } from '@/lib/api'
import { countdown, plural, relativeDay } from '@/lib/format'
import { usePageTitle } from '@/lib/scroll'
import { Header, MetaRow, SimilarRail } from './TitlePage'

/** A catalogue title you don't track yet: everything about it, and Add. */
export default function Preview() {
  const [p] = useSearchParams()
  const num = (k: string) => (p.get(k) ? Number(p.get(k)) : null)
  const type = p.get('tmdbType')
  const ref = {
    tmdbId: num('tmdbId'),
    tmdbType: type === 'tv' || type === 'movie' ? type : null,
    anilistId: num('anilistId'),
    tvmazeId: num('tvmazeId'),
    kind: toKind(p.get('kind')) as Kind,
  } as const
  const owned = useOwned()({ ...ref, title: p.get('title') ?? '', year: toYear(p.get('year')) })
  const q = useQuery({ queryKey: ['details', ref], queryFn: () => api.details(ref), staleTime: 15 * 60_000, enabled: !owned })

  usePageTitle(p.get('title') ?? q.data?.title)

  if (owned) return <Navigate to={`/title/${owned.id}`} replace />
  if (q.isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="size-6 animate-spin text-ink-3" />
      </div>
    )
  }
  if (!q.data) {
    return (
      <div className="pt-20 lg:pt-10" role="alert">
        <Empty icon={<WifiOff className="size-7" />} title="Couldn't load that title" action={<button className="btn-primary" onClick={() => void q.refetch()}>Try again</button>}>
          The catalogue may be unreachable.
        </Empty>
      </div>
    )
  }

  const d = q.data
  const candidate: Candidate = d
  const episodes = d.seasons.reduce((n, s) => n + s.total, 0)

  return (
    <div className="pb-8">
      <Header art={d} poster={<Poster src={d.poster} title={d.title} size="w500" eager className="shadow-xl shadow-black/30 ring-1 ring-line" />}>
        <h1 className="font-display text-3xl leading-tight font-medium text-balance wrap-anywhere md:text-5xl">{d.title}</h1>
        <MetaRow c={d} runtime={d.runtime} airStatus={d.airStatus} />
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <AddButton candidate={candidate} />
          {d.seasons.length > 0 && (
            <span className="text-sm text-ink-2">
              {plural(d.seasons.length, 'season')}
              {episodes ? ` · ${plural(episodes, 'episode')}` : ''}
            </span>
          )}
        </div>
        {d.nextEpisode && (
          <div className="mt-4 inline-flex items-center gap-2 text-sm text-ink-2">
            <CalendarClock className="size-4 text-ink-3" />
            {d.nextEpisode.name === 'Release' ? 'Releases' : `Episode ${d.nextEpisode.number}`} {relativeDay(d.nextEpisode.airingAt).toLowerCase()} ({countdown(d.nextEpisode.airingAt)})
          </div>
        )}
      </Header>
      {d.overview && (
        <section className="mt-10 px-4 md:px-8">
          <h2 className="section-title mb-2">Overview</h2>
          <p className="max-w-3xl leading-relaxed wrap-anywhere whitespace-pre-line text-ink-2">{d.overview}</p>
        </section>
      )}
      <SimilarRail c={d} />
    </div>
  )
}
