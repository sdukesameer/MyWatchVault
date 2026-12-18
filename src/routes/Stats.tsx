import { useMemo, useState, type ReactNode } from 'react'
import { Clock, Film, Star, Tv, Trophy } from 'lucide-react'
import { STATUSES } from '@shared/types'
import { TitleCard } from '@/components/Cards'
import { Rail } from '@/components/ui'
import { STATUS_LABEL, STATUS_TONE, KIND_LABEL } from '@/lib/format'
import { useTitles } from '@/lib/queries'
import { computeStats } from '@/lib/select'
import { cn } from '@/lib/cn'

function Tile({ icon, label, value, sub }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card p-4 md:p-5">
      <div className="flex items-center gap-2 text-xs font-semibold text-ink-3">
        {icon} {label}
      </div>
      <div className="mt-2 font-display text-3xl font-bold tracking-tight md:text-4xl">{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-3">{sub}</div>}
    </div>
  )
}

/** Vertical bars, one series, value on hover and on the tallest bar. */
function Columns({ data }: { data: { label: string; value: number; hint: string }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d.value))
  const peak = data.findIndex((d) => d.value === max)
  return (
    <div>
      <div className="relative flex h-44 items-end gap-[2px] border-b border-line">
        {data.map((d, i) => (
          <div
            key={d.label}
            className="group relative flex h-full flex-1 items-end"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            title={d.hint}
          >
            <div
              className={cn('w-full rounded-t-[4px] transition-colors', hover === i ? 'bg-accent-2' : 'bg-accent')}
              style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value ? 3 : 0 }}
            />
            {(hover === i || (hover === null && i === peak && d.value > 0)) && (
              <div className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 rounded-md bg-surface-2 px-2 py-1 text-[11px] font-semibold whitespace-nowrap shadow-lg ring-1 ring-line">
                {d.hint}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-[2px]">
        {data.map((d) => (
          <div key={d.label} className="flex-1 text-center text-[10px] text-ink-3">
            {d.label}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Horizontal bars with the label and value written out. */
function Bars({ data, format }: { data: { label: string; value: number }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <div className="space-y-2.5">
      {data.map((d) => (
        <div key={d.label} title={`${d.label}: ${format(d.value)}`}>
          <div className="mb-1 flex justify-between text-xs">
            <span className="font-medium">{d.label}</span>
            <span className="text-ink-3 tabular-nums">{format(d.value)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-accent" style={{ width: `${(d.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function Stats() {
  const { data: titles = [] } = useTitles()
  const s = useMemo(() => computeStats(titles), [titles])
  const hours = Math.round(s.minutes / 60)

  return (
    <div className="space-y-8 pt-6 lg:pt-10">
      <div className="px-4 md:px-8">
        <h1 className="font-display text-3xl font-bold md:text-4xl">Your stats</h1>
        <p className="mt-1 text-sm text-ink-3">Time is counted from real runtimes where the catalogue knows them.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 px-4 md:px-8 lg:grid-cols-4">
        <Tile icon={<Clock className="size-4" />} label="Time watched" value={`${hours.toLocaleString()}h`} sub={`≈ ${(hours / 24).toFixed(1)} days of your life`} />
        <Tile icon={<Tv className="size-4" />} label="Episodes" value={s.episodes.toLocaleString()} sub={`${(s.byStatus.get('watching') ?? 0)} shows in progress`} />
        <Tile icon={<Film className="size-4" />} label="Movies finished" value={s.movies.toLocaleString()} sub={`${s.total} titles in the vault`} />
        <Tile icon={<Star className="size-4" />} label="Average rating" value={s.avgRating ? s.avgRating.toFixed(1) : '—'} sub={`${s.rated} rated`} />
      </div>

      <div className="grid gap-4 px-4 md:px-8 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="section-title">Completed per month</h2>
          <p className="mb-5 text-xs text-ink-3">Last 12 months</p>
          <Columns data={s.months.map((m) => ({ label: m.label, value: m.count, hint: `${m.label}: ${m.count} completed` }))} />
        </section>

        <section className="card p-5">
          <h2 className="section-title mb-4">By status</h2>
          <div className="flex h-3 gap-[2px] overflow-hidden rounded-full">
            {STATUSES.map((st) => {
              const n = s.byStatus.get(st) ?? 0
              return n ? <div key={st} className={STATUS_TONE[st].dot} style={{ flex: n }} title={`${STATUS_LABEL[st]}: ${n}`} /> : null
            })}
          </div>
          <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            {STATUSES.map((st) => (
              <li key={st} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <span className={cn('size-2.5 rounded-full', STATUS_TONE[st].dot)} /> {STATUS_LABEL[st]}
                </span>
                <span className="font-semibold tabular-nums">{s.byStatus.get(st) ?? 0}</span>
              </li>
            ))}
          </ul>
          <h3 className="mt-6 mb-3 text-sm font-semibold">By type</h3>
          <Bars data={[...s.byKind.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: KIND_LABEL[k], value: v }))} format={(n) => `${n}`} />
        </section>

        <section className="card p-5">
          <h2 className="section-title">Top genres</h2>
          <p className="mb-4 text-xs text-ink-3">By hours watched</p>
          {s.topGenres.length ? (
            <Bars data={s.topGenres.map(([g, m]) => ({ label: g, value: m }))} format={(m) => `${Math.round(m / 60)}h`} />
          ) : (
            <p className="text-sm text-ink-3">Genres appear once titles are synced.</p>
          )}
        </section>

        <section className="card p-5">
          <h2 className="section-title">How you rate</h2>
          <p className="mb-5 text-xs text-ink-3">{s.rated} rated titles</p>
          <Columns data={s.ratingDist.map((n, i) => ({ label: `${i + 1}★`, value: n, hint: `${i + 1}★: ${n} titles` }))} />
          {s.decades.length > 0 && (
            <>
              <h3 className="mt-6 mb-3 text-sm font-semibold">Completed, by decade of release</h3>
              <Bars data={s.decades.map(([d, n]) => ({ label: `${d}s`, value: n }))} format={(n) => `${n}`} />
            </>
          )}
        </section>
      </div>

      {s.topRated.length > 0 && (
        <Rail
          title={
            <span className="flex items-center gap-2">
              <Trophy className="size-5 text-star" /> Your 5-star shelf
            </span>
          }
        >
          {s.topRated.map((t) => (
            <TitleCard key={t.id} title={t} className="w-32 shrink-0 snap-start md:w-40" />
          ))}
        </Rail>
      )}
    </div>
  )
}
