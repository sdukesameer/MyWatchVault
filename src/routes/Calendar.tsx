import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, Clapperboard, Plus, X } from 'lucide-react'
import type { Title } from '@shared/types'
import { episodeLabel, nextUp, seasonTag, unwatchedAired } from '@shared/progress'
import { Poster } from '@/components/Poster'
import { Empty, Segmented } from '@/components/ui'
import { useTitleActions } from '@/lib/actions'
import { countdown, relativeDay, timeOf } from '@/lib/format'
import { useTitles } from '@/lib/queries'
import { airing, availableNow } from '@/lib/select'
import { cn } from '@/lib/cn'

const dayKey = (unix: number) => new Date(unix * 1000).toDateString()
type View = 'upcoming' | 'ready'

export default function Calendar() {
  const { data: titles = [] } = useTitles()
  const [params, setParams] = useSearchParams()
  const [day, setDay] = useState<string | null>(null)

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
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    return Array.from({ length: 14 }, (_, i) => {
      const date = new Date(start.getTime() + i * 86_400_000)
      const key = date.toDateString()
      return { key, date, count: upcoming.filter((t) => dayKey(t.nextEpisode!.airingAt) === key).length }
    })
  }, [upcoming])

  const asked = params.get('view')
  const view: View = asked === 'ready' || asked === 'upcoming' ? asked : !days.length && ready.length ? 'ready' : 'upcoming'
  const setView = (v: View) => {
    setDay(null)
    setParams(v === 'upcoming' ? {} : { view: v }, { replace: true })
  }
  const shown = day ? days.filter(([k]) => k === day) : days

  return (
    <div className="px-4 pt-6 md:px-8 lg:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold md:text-4xl">Calendar</h1>
          <p className="mt-1 text-sm text-ink-3">Air times are in your timezone.</p>
        </div>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'upcoming', label: <>Coming up{upcoming.length > 0 && <span className="ml-1.5 text-ink-3">{upcoming.length}</span>}</> },
            { value: 'ready', label: <>Ready to watch{ready.length > 0 && <span className="ml-1.5 text-ink-3">{ready.length}</span>}</> },
          ]}
        />
      </div>

      {view === 'upcoming' ? (
        <>
          <div className="no-scrollbar -mx-4 mt-5 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:scroll-px-0 md:px-0" role="toolbar" aria-label="Pick a day">
            {strip.map((d, i) => {
              const active = day === d.key
              return (
                <button
                  key={d.key}
                  disabled={!d.count}
                  aria-pressed={active}
                  onClick={() => setDay(active ? null : d.key)}
                  className={cn(
                    'flex w-[3.25rem] shrink-0 snap-start flex-col items-center rounded-2xl border py-2 transition',
                    active ? 'border-transparent bg-brand text-white shadow-lg shadow-accent/30' : i === 0 ? 'border-accent/60 bg-accent/10' : 'border-line bg-surface',
                    d.count ? !active && 'hover:border-line-strong' : 'opacity-40',
                  )}
                >
                  <span className={cn('text-[10px] font-semibold tracking-wide uppercase', active ? 'text-white/80' : 'text-ink-3')}>
                    {i === 0 ? 'Today' : d.date.toLocaleDateString(undefined, { weekday: 'short' })}
                  </span>
                  <span className="font-display text-lg leading-tight font-bold">{d.date.getDate()}</span>
                  <span className="mt-0.5 flex h-1.5 gap-0.5">
                    {Array.from({ length: Math.min(d.count, 4) }, (_, k) => (
                      <span key={k} className={cn('size-1.5 rounded-full', active ? 'bg-white' : 'bg-accent-2')} />
                    ))}
                  </span>
                </button>
              )
            })}
          </div>

          {day && (
            <button className="chip mt-3" data-active="true" onClick={() => setDay(null)}>
              {relativeDay(shown[0]?.[1][0]?.nextEpisode?.airingAt ?? 0)} only <X className="size-3.5" />
            </button>
          )}

          {!days.length ? (
            <Empty icon={<CalendarDays className="size-7" />} title="Nothing scheduled">
              When a show you follow announces its next episode, it shows up here. Sync runs every hour.
            </Empty>
          ) : (
            <div className="mt-4 space-y-6 md:max-w-3xl">
              {shown.map(([key, items]) => (
                <section key={key} aria-label={relativeDay(items[0].nextEpisode!.airingAt)}>
                  {/* Solid background, so cards never show through while it sticks. */}
                  <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-4 flex items-baseline gap-2 bg-bg/95 px-4 py-2 backdrop-blur md:static md:mx-0 md:bg-transparent md:px-0 lg:top-0">
                    <DayHeading unix={items[0].nextEpisode!.airingAt} />
                    <span className="ml-auto text-xs text-ink-3">{items.length === 1 ? '1 show' : `${items.length} shows`}</span>
                  </div>
                  <ul className="mt-1 space-y-2">
                    {items.map((t) => (
                      <li key={t.id}>
                        <UpcomingRow t={t} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      ) : !ready.length ? (
        <Empty icon={<Clapperboard className="size-7" />} title="All caught up">
          Shows you're watching with aired, unwatched episodes appear here.
        </Empty>
      ) : (
        <ul className="mt-5 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {ready.map((t) => (
            <li key={t.id} className="min-w-0">
              <ReadyRow t={t} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** "Friday · December 25"; days far enough out to already show their date get no second line. */
function DayHeading({ unix }: { unix: number }) {
  const label = relativeDay(unix)
  return (
    <>
      <h2 className="font-display text-lg font-semibold">{label}</h2>
      {!/\d/.test(label) && <span className="text-xs text-ink-3">{new Date(unix * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</span>}
    </>
  )
}

function UpcomingRow({ t }: { t: Title }) {
  const ne = t.nextEpisode!
  const release = ne.name === 'Release'
  const named = ne.name && !release && !/^Episode \d+$/.test(ne.name) && ne.name !== 'TBA'
  return (
    <Link to={`/title/${t.id}`} className="card flex min-w-0 items-center gap-3 p-2.5 transition hover:border-line-strong hover:bg-surface-2">
      <Poster src={t.poster} title={t.title} kind={t.kind} size="w185" className="w-11 shrink-0" rounded="rounded-lg" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{t.title}</div>
        <div className="truncate text-xs text-ink-3">
          {release ? 'Release day' : `${ne.season ? `${seasonTag(ne.season)} · ` : ''}Episode ${ne.number}${named ? ` · ${ne.name}` : ''}`}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="text-sm font-semibold whitespace-nowrap tabular-nums">{release ? 'All day' : timeOf(ne.airingAt)}</div>
        <div className="text-[11px] whitespace-nowrap text-ink-3">{countdown(ne.airingAt)}</div>
      </div>
    </Link>
  )
}

function ReadyRow({ t }: { t: Title }) {
  const { watchNext } = useTitleActions()
  const n = nextUp(t)!
  return (
    <div className="card flex min-w-0 items-center gap-3 p-2.5">
      <Link to={`/title/${t.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Poster src={t.poster} title={t.title} kind={t.kind} size="w185" className="w-11 shrink-0" rounded="rounded-lg" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{t.title}</div>
          <div className="truncate text-xs text-ink-3">
            Next {episodeLabel(n)} · {unwatchedAired(t)} unwatched
          </div>
        </div>
      </Link>
      <button className="btn-ghost btn-sm shrink-0" onClick={() => watchNext(t)} aria-label={`Watched ${episodeLabel(n)} of ${t.title}`}>
        <Plus className="size-3.5" strokeWidth={3} /> EP
      </button>
    </div>
  )
}
