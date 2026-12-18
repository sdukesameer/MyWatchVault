import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Plus, Tv } from 'lucide-react'
import type { Title } from '@shared/types'
import { episodeLabel, nextUp, unwatchedAired } from '@shared/progress'
import { Poster } from '@/components/Poster'
import { Empty } from '@/components/ui'
import { useTitleActions } from '@/lib/actions'
import { countdown, relativeDay, timeOf } from '@/lib/format'
import { useTitles } from '@/lib/queries'
import { airing, availableNow } from '@/lib/select'
import { cn } from '@/lib/cn'

const dayKey = (unix: number) => new Date(unix * 1000).toDateString()

export default function Calendar() {
  const { data: titles = [] } = useTitles()
  const { watchNext } = useTitleActions()

  const { upcoming, days, ready } = useMemo(() => {
    const upcoming = airing(titles, 45)
    const groups = new Map<string, Title[]>()
    for (const t of upcoming) {
      const k = dayKey(t.nextEpisode!.airingAt)
      groups.set(k, [...(groups.get(k) ?? []), t])
    }
    return { upcoming, days: [...groups.entries()], ready: availableNow(titles) }
  }, [titles])

  // Two-week strip: how busy each day is.
  const strip = useMemo(() => {
    const out: { key: string; date: Date; count: number }[] = []
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    for (let i = 0; i < 14; i++) {
      const d = new Date(start.getTime() + i * 86_400_000)
      out.push({ key: d.toDateString(), date: d, count: upcoming.filter((t) => dayKey(t.nextEpisode!.airingAt) === d.toDateString()).length })
    }
    return out
  }, [upcoming])

  return (
    <div className="px-4 pt-6 md:px-8 lg:pt-10">
      <h1 className="font-display text-3xl font-bold md:text-4xl">Calendar</h1>
      <p className="mt-1 text-sm text-ink-3">New episodes and releases for everything you follow. Air times are in your timezone.</p>

      <div className="no-scrollbar -mx-4 mt-6 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
        {strip.map((d, i) => (
          <a
            key={d.key}
            href={d.count ? `#day-${i}` : undefined}
            onClick={(e) => {
              if (!d.count) return
              e.preventDefault()
              document.getElementById(`d-${d.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
            className={cn(
              'flex w-14 shrink-0 flex-col items-center rounded-2xl border py-2.5 transition',
              i === 0 ? 'border-accent/60 bg-accent/10' : 'border-line bg-surface',
              d.count ? 'hover:border-line-strong' : 'opacity-50',
            )}
          >
            <span className="text-[10px] font-semibold tracking-wide text-ink-3 uppercase">{d.date.toLocaleDateString(undefined, { weekday: 'short' })}</span>
            <span className="font-display text-lg font-bold">{d.date.getDate()}</span>
            <span className="mt-0.5 flex h-1.5 gap-0.5">
              {Array.from({ length: Math.min(d.count, 4) }, (_, k) => (
                <span key={k} className="size-1.5 rounded-full bg-accent-2" />
              ))}
            </span>
          </a>
        ))}
      </div>

      {ready.length > 0 && (
        <section className="mt-10">
          <h2 className="section-title mb-3">Out now · ready to watch</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ready.map((t) => {
              const n = nextUp(t)!
              return (
                <div key={t.id} className="card flex items-center gap-3 p-2.5">
                  <Link to={`/title/${t.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Poster src={t.poster} title={t.title} kind={t.kind} size="w185" className="w-12 shrink-0" rounded="rounded-lg" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{t.title}</div>
                      <div className="text-xs text-ink-3">
                        Next {episodeLabel(n)} · {unwatchedAired(t)} unwatched
                      </div>
                    </div>
                  </Link>
                  <button className="btn-ghost btn-sm shrink-0" onClick={() => watchNext(t)} aria-label={`Watched ${episodeLabel(n)} of ${t.title}`}>
                    <Plus className="size-3.5" strokeWidth={3} /> EP
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className="mt-10">
        <h2 className="section-title mb-3">Coming up</h2>
        {!days.length ? (
          <Empty icon={<CalendarDays className="size-7" />} title="Nothing scheduled">
            When a show you follow announces its next episode, it shows up here. Sync runs every hour.
          </Empty>
        ) : (
          <div className="space-y-8">
            {days.map(([key, items]) => (
              <div key={key} id={`d-${key}`} className="scroll-mt-28 md:grid md:grid-cols-[140px_1fr] md:gap-6">
                <div className="sticky top-14 z-10 mb-3 py-1 md:static md:mb-0">
                  <div className="font-display text-lg font-semibold">{relativeDay(items[0].nextEpisode!.airingAt)}</div>
                  <div className="text-xs text-ink-3">{new Date(items[0].nextEpisode!.airingAt * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</div>
                </div>
                <div className="space-y-2">
                  {items.map((t) => {
                    const ne = t.nextEpisode!
                    const release = ne.name === 'Release'
                    return (
                      <Link key={t.id} to={`/title/${t.id}`} className="card flex items-center gap-4 p-3 transition hover:border-line-strong hover:bg-surface-2">
                        <div className="w-14 shrink-0 text-center">
                          <div className="text-sm font-bold tabular-nums">{release ? '—' : timeOf(ne.airingAt)}</div>
                          <div className="text-[10px] text-ink-3">{countdown(ne.airingAt)}</div>
                        </div>
                        <Poster src={t.poster} title={t.title} kind={t.kind} size="w185" className="w-11 shrink-0" rounded="rounded-lg" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold">{t.title}</div>
                          <div className="truncate text-xs text-ink-3">
                            {release ? (
                              'Release day'
                            ) : (
                              <>
                                {ne.season ? `S${ne.season} · ` : ''}Episode {ne.number}
                                {ne.name && !/^Episode \d+$/.test(ne.name) ? ` · ${ne.name}` : ''}
                              </>
                            )}
                          </div>
                        </div>
                        <Tv className="hidden size-4 text-ink-3 sm:block" />
                      </Link>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
