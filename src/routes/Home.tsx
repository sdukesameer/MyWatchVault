import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays, Info, LibraryBig, Plus, Search, Upload } from 'lucide-react'
import type { Title } from '@shared/types'
import { episodeLabel, isEpisodic, nextUp, seasonTag, watchedCount, totalCount } from '@shared/progress'
import { Backdrop, Poster } from '@/components/Poster'
import { TitleCard } from '@/components/Cards'
import { useSearchPalette } from '@/components/SearchPalette'
import { Empty, EpisodeStrip, Rail } from '@/components/ui'
import { useTitleActions } from '@/lib/actions'
import { KIND_LABEL, airTime, countdown, plural, relativeDay, relativeDayInline } from '@/lib/format'
import { useTitles } from '@/lib/queries'
import { airing, availableNow, continueWatching, newEpisodes, recentlyCompleted, watchlist } from '@/lib/select'
import { cn } from '@/lib/cn'

const ROTATE_MS = 8000

function Hero({ items, label }: { items: Title[]; label: string }) {
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const { watchNext } = useTitleActions()
  const t = items[Math.min(i, items.length - 1)]

  // One timer per slide, so a swipe or a dot restarts the countdown.
  useEffect(() => {
    if (paused || items.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setTimeout(() => setI((x) => (x + 1) % items.length), ROTATE_MS)
    return () => window.clearTimeout(id)
  }, [paused, items.length, i])

  // Swipe left/right to move between titles. Vertical drags still scroll the page.
  const touch = useRef<{ x: number; y: number; swiped: boolean } | null>(null)
  const go = (step: number) => setI((x) => (x + step + items.length) % items.length)

  if (!t) return null
  const next = nextUp(t)
  const episodic = isEpisodic(t.kind)

  return (
    <section
      className="relative isolate touch-pan-y overflow-hidden select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={(e) => {
        const p = e.touches[0]
        touch.current = { x: p.clientX, y: p.clientY, swiped: false }
        setPaused(true)
      }}
      onTouchEnd={(e) => {
        const start = touch.current
        setPaused(false)
        if (!start || items.length < 2) return
        const p = e.changedTouches[0]
        const dx = p.clientX - start.x
        const dy = p.clientY - start.y
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          start.swiped = true
          go(dx < 0 ? 1 : -1)
        }
      }}
      // A swipe that ends on the poster or a button shouldn't also open it.
      onClickCapture={(e) => {
        if (touch.current?.swiped) {
          e.preventDefault()
          e.stopPropagation()
          touch.current = null
        }
      }}
      aria-roledescription="carousel"
    >
      <Backdrop key={`art-${t.id}`} src={t.backdrop} fallback={t.poster} title={t.title} />
      <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/70 to-bg/10" />
      <div className="absolute inset-0 bg-gradient-to-r from-bg/90 via-bg/40 to-transparent" />

      <div key={`body-${t.id}`} className="relative flex min-h-[460px] animate-rise items-end gap-8 px-4 pt-28 pb-10 md:min-h-[540px] md:px-8 lg:pt-16">
        <div className="max-w-2xl min-w-0 flex-1">
          <div className="mb-3 text-sm font-medium text-ink-2">{label}</div>
          {/* Long names get a smaller size and four lines at most, so the buttons stay on the first screen. */}
          <h1
            className={cn(
              'line-clamp-4 pb-1 font-display leading-[1.1] font-medium text-balance wrap-anywhere',
              t.title.length > 48 ? 'text-3xl md:text-5xl' : 'text-4xl md:text-6xl',
            )}
          >
            {t.title}
          </h1>
          <div className="mt-3 text-sm text-ink-2">{[t.year, KIND_LABEL[t.kind], ...t.genres.slice(0, 3)].filter(Boolean).join(' · ')}</div>
          {t.overview && <p className="mt-4 line-clamp-2 max-w-xl text-sm wrap-anywhere text-ink-2 md:line-clamp-3 md:text-base">{t.overview}</p>}

          {episodic && (
            <div className="mt-5 max-w-sm">
              <div className="mb-1.5 flex justify-between text-xs text-ink-2">
                <span className="font-medium text-ink">{next ? `Up next · ${episodeLabel(next)}` : 'All caught up'}</span>
                <span>
                  {watchedCount(t)}/{totalCount(t) || '?'} episodes
                </span>
              </div>
              <EpisodeStrip title={t} max={40} className="h-2" />
            </div>
          )}
          {t.nextEpisode && (
            <div className="mt-3 inline-flex items-center gap-2 text-xs text-ink-2">
              <CalendarDays className="size-3.5 text-ink-3" />
              {t.nextEpisode.name === 'Release' ? 'Releases' : `Episode ${t.nextEpisode.number} airs`} {relativeDayInline(t.nextEpisode.airingAt)} · {airTime(t.nextEpisode)}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {episodic && next && t.status !== 'plan-to-watch' && (
              <button className="btn-primary px-5 py-3" onClick={() => watchNext(t)}>
                <Plus className="size-4" /> Watched {episodeLabel(next)}
              </button>
            )}
            <Link to={`/title/${t.id}`} className="btn-ghost px-5 py-3">
              <Info className="size-4" /> Details
            </Link>
          </div>
        </div>
        <Link to={`/title/${t.id}`} className="hidden w-52 shrink-0 xl:block">
          <Poster src={t.poster} title={t.title} size="w500" eager className="shadow-xl shadow-black/30 ring-1 ring-line" />
        </Link>
      </div>

      {items.length > 1 && (
        <div className="absolute right-2 bottom-1 flex md:right-6">
          {items.map((x, n) => (
            <button
              key={x.id}
              onClick={() => setI(n)}
              aria-label={`Show ${x.title}`}
              aria-current={n === i}
              className="group/dot px-[9px] py-3"
            >
              <span className={cn('block h-1.5 rounded-full transition-colors', n === i ? 'w-6 bg-ink' : 'w-1.5 bg-ink/30 group-hover/dot:bg-ink/60')} />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

function AiringStrip({ items }: { items: Title[] }) {
  return (
    <Rail
      title="Airing this week"
      action={
        <Link to="/calendar" className="btn-quiet btn-sm">
          Calendar <ArrowRight className="size-3.5" />
        </Link>
      }
    >
      {items.map((t) => {
        const ne = t.nextEpisode!
        return (
          <Link key={t.id} to={`/title/${t.id}`} className="card flex w-72 shrink-0 snap-start items-center gap-3 p-2.5 transition hover:border-line-strong hover:bg-surface-2 active:scale-[0.98]">
            <Poster src={t.poster} title={t.title} size="w185" className="w-12 shrink-0" rounded="rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-ink-2">
                {relativeDay(ne.airingAt)} · {airTime(ne)}
              </div>
              <div className="truncate text-sm font-medium">{t.title}</div>
              <div className="truncate text-xs text-ink-3">
                {ne.name === 'Release' ? 'Release day' : `${ne.season ? `${seasonTag(ne.season)} · ` : ''}E${ne.number}`} · {countdown(ne.airingAt)}
              </div>
            </div>
          </Link>
        )
      })}
    </Rail>
  )
}

function CardRail({ title, items, action }: { title: string; items: Title[]; action?: React.ReactNode }) {
  if (!items.length) return null
  return (
    <Rail title={title} action={action}>
      {items.slice(0, 24).map((t) => (
        <TitleCard key={t.id} title={t} className="w-32 shrink-0 snap-start sm:w-36 md:w-40" />
      ))}
    </Rail>
  )
}

export default function Home() {
  const { data: titles = [] } = useTitles()
  const openSearch = useSearchPalette()

  const sets = useMemo(() => {
    const cw = continueWatching(titles)
    const fresh = newEpisodes(titles)
    const now = availableNow(titles)
    const wl = watchlist(titles)
    return {
      hero: (cw.length ? cw : fresh.length ? fresh : wl).slice(0, 8),
      heroLabel: cw.length ? 'Continue watching' : fresh.length ? 'New episodes' : 'From your watchlist',
      fresh,
      upNext: now.filter((t) => !t.hasNew),
      continueWatching: cw,
      airing: airing(titles, 7),
      watchlist: wl,
      completed: recentlyCompleted(titles),
    }
  }, [titles])

  if (!titles.length) {
    return (
      <div className="pt-20 lg:pt-10">
        <Empty icon={<LibraryBig className="size-7" />} title="Your vault is empty" action={
          <div className="flex flex-wrap justify-center gap-3">
            <button className="btn-primary" onClick={() => openSearch()}>
              <Search className="size-4" /> Find something to watch
            </button>
            <Link to="/settings#import" className="btn-ghost">
              <Upload className="size-4" /> Import a list
            </Link>
          </div>
        }>
          Track anime, series and movies. WatchVault keeps count of every episode, tells you when new ones air, and suggests what to watch next.
        </Empty>
      </div>
    )
  }

  return (
    // Without a hero (everything finished) the first rail has to clear the bar floating over it.
    <div className={cn('space-y-10', !sets.hero.length && 'pt-[calc(4.5rem+env(safe-area-inset-top))] lg:pt-10')}>
      <Hero items={sets.hero} label={sets.heroLabel} />
      <CardRail title="New episodes for you" items={sets.fresh} />
      {sets.airing.length > 0 && <AiringStrip items={sets.airing} />}
      <CardRail title="Continue watching" items={sets.continueWatching} />
      <CardRail title="Ready to watch" items={sets.upNext.filter((t) => t.status !== 'watching')} />
      <CardRail
        title="Up next from your watchlist"
        items={sets.watchlist}
        action={
          <Link to="/library?status=plan-to-watch" className="btn-quiet btn-sm">
            All <ArrowRight className="size-3.5" />
          </Link>
        }
      />
      <CardRail title="Recently completed" items={sets.completed} />
      <div className="flex justify-center px-4 pb-4">
        <Link to="/library" className="btn-ghost">
          <LibraryBig className="size-4" /> {titles.length === 1 ? 'Open your library' : `Browse all ${plural(titles.length, 'title')}`}
        </Link>
      </div>
    </div>
  )
}
