import { useMemo, useState, type ReactNode } from 'react'
import { STATUSES } from '@shared/types'
import { TitleCard } from '@/components/Cards'
import { Rail } from '@/components/ui'
import { STATUS_LABEL, STATUS_TONE, KIND_LABEL, plural } from '@/lib/format'
import { useTitles } from '@/lib/queries'
import { computeStats } from '@/lib/select'
import { cn } from '@/lib/cn'

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card p-4 md:p-5">
      <div className="text-xs font-medium text-ink-3">{label}</div>
      <div className="mt-2 font-display text-3xl font-medium tabular-nums md:text-4xl">{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-3">{sub}</div>}
    </div>
  )
}

/** Vertical bars, one series. The tallest carries the accent and its value; the rest show theirs on hover. */
function Columns({ data }: { data: { label: string; value: number; hint: string }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d.value))
  const peak = data.findIndex((d) => d.value === max)
  return (
    // Room above the tallest bar for its label, which otherwise covers the caption.
    <div className="pt-4" role="img" aria-label={data.map((d) => d.hint).join(', ')}>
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
              className={cn('w-full rounded-t-[4px] transition-colors', i === peak ? 'bg-accent' : hover === i ? 'bg-bar-hover' : 'bg-bar')}
              style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value ? 3 : 0 }}
            />
            {(hover === i || (hover === null && i === peak && d.value > 0)) && (
              <div
                className={cn(
                  'absolute bottom-full mb-1 rounded-md bg-surface-2 px-2 py-1 text-[11px] font-medium whitespace-nowrap ring-1 ring-line',
                  // Near an edge it lines up with its bar, so it never runs off a phone screen.
                  i < data.length / 3 ? 'left-0' : i >= (data.length * 2) / 3 ? 'right-0' : 'left-1/2 -translate-x-1/2',
                )}
              >
                {d.hint}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-[2px]">
        {data.map((d, i) => (
          // Twelve month names don't fit a phone, so it shows every second one, counting back from this month.
          <div key={d.label} className={cn('flex-1 text-center text-[11px] whitespace-nowrap text-ink-3', data.length > 6 && (data.length - i) % 2 === 0 && 'max-sm:invisible')}>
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
          <div className="h-2 overflow-hidden rounded-full bg-track">
            <div className="h-full rounded-full bg-bar" style={{ width: `${(d.value / max) * 100}%` }} />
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
        <h1 className="font-display text-3xl font-medium md:text-4xl">Your stats</h1>
        <p className="mt-1 text-sm text-ink-3">Time is counted from real runtimes where the catalogue knows them.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 px-4 md:px-8 lg:grid-cols-4">
        <Tile label="Time watched" value={`${hours.toLocaleString()}h`} sub={`≈ ${(hours / 24).toFixed(1)} days of your life`} />
        <Tile label="Episodes" value={s.episodes.toLocaleString()} sub={`${plural(s.byStatus.get('watching') ?? 0, 'title')} in progress`} />
        <Tile label="Movies finished" value={s.movies.toLocaleString()} sub={`${plural(s.total, 'title')} in the vault`} />
        <Tile label="Average rating" value={s.avgRating ? s.avgRating.toFixed(1) : '—'} sub={`${s.rated.toLocaleString()} rated`} />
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
                <span className="font-medium tabular-nums">{(s.byStatus.get(st) ?? 0).toLocaleString()}</span>
              </li>
            ))}
          </ul>
          <h3 className="mt-6 mb-3 text-sm font-medium">By type</h3>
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
          <p className="mb-5 text-xs text-ink-3">{plural(s.rated, 'rated title')}</p>
          <Columns data={s.ratingDist.map((n, i) => ({ label: `${i + 1}★`, value: n, hint: `${i + 1}★: ${plural(n, 'title')}` }))} />
          {s.decades.length > 0 && (
            <>
              <h3 className="mt-6 mb-3 text-sm font-medium">Completed, by decade of release</h3>
              <Bars data={s.decades.map(([d, n]) => ({ label: `${d}s`, value: n }))} format={(n) => `${n}`} />
            </>
          )}
        </section>
      </div>

      {s.topRated.length > 0 && (
        <Rail
          title="Your 5-star shelf"
        >
          {s.topRated.map((t) => (
            <TitleCard key={t.id} title={t} className="w-32 shrink-0 snap-start md:w-40" />
          ))}
        </Rail>
      )}
    </div>
  )
}
