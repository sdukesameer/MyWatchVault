import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronLeft, ChevronRight, Star, X } from 'lucide-react'
import type { Status, Title } from '@shared/types'
import { STATUSES } from '@shared/types'
import { episodeStrip, progress, totalCount, watchedCount } from '@shared/progress'
import { STATUS_LABEL, STATUS_TONE } from '@/lib/format'
import { cn } from '@/lib/cn'

interface ProgressProps {
  title: Title
  /** Drawn over artwork, which is dark in both themes. */
  art?: boolean
  className?: string
}

const progressAria = (t: Title) => ({
  role: 'progressbar',
  'aria-label': `${watchedCount(t)} of ${totalCount(t) || '?'} episodes watched`,
  'aria-valuenow': Math.round(progress(t) * 100),
  'aria-valuemin': 0,
  'aria-valuemax': 100,
})

function ProgressBar({ title: t, art, className }: ProgressProps) {
  return (
    <div className={cn('overflow-hidden rounded-full', art ? 'bg-white/25' : 'bg-track', className)} {...progressAria(t)}>
      <div
        className={cn('h-full rounded-full transition-transform duration-300', art ? 'bg-art-accent' : 'bg-accent')}
        style={{ transform: `translateX(${(progress(t) - 1) * 100}%)` }}
      />
    </div>
  )
}

// Unwatched ticks are half height too, so the boundary never depends on colour alone.
const TICK = {
  page: { watched: 'h-full bg-accent', aired: 'h-1/2 bg-tick', unaired: 'h-1/2 bg-track' },
  art: { watched: 'h-full bg-art-accent', aired: 'h-1/2 bg-white/65', unaired: 'h-1/2 bg-white/25' },
}

/** One tick per episode: watched, out but unwatched, or not aired yet. Long or unknown runs get a plain bar. */
export function EpisodeStrip({ max, ...props }: ProgressProps & { max: number }) {
  const { title: t, art, className } = props
  const ticks = episodeStrip(t, max)
  if (!ticks) return <ProgressBar {...props} />
  const tone = art ? TICK.art : TICK.page
  return (
    <div className={cn('flex items-end gap-px', className)} {...progressAria(t)}>
      {ticks.map((state, i) => (
        <span key={i} className={cn('min-w-0 flex-1 rounded-[1px] transition-colors', tone[state])} />
      ))}
    </div>
  )
}

export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  const tone = STATUS_TONE[status]
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium', tone.bg, tone.text, className)}>
      <span className={cn('size-1.5 rounded-full', tone.dot)} />
      {STATUS_LABEL[status]}
    </span>
  )
}

/** 1–5 stars. Clicking the current rating clears it. */
export function Stars({ value, onChange, size = 'size-5', readOnly }: { value: number; onChange?: (n: number) => void; size?: string; readOnly?: boolean }) {
  const [hover, setHover] = useState(0)
  const shown = hover || value
  return (
    <div className="inline-flex items-center" onMouseLeave={() => setHover(0)} role={readOnly ? undefined : 'radiogroup'} aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={readOnly}
          role={readOnly ? undefined : 'radio'}
          aria-checked={value === n}
          aria-label={`${n} star${n > 1 ? 's' : ''}`}
          className="p-0.5"
          onMouseEnter={() => !readOnly && setHover(n)}
          onClick={() => onChange?.(value === n ? 0 : n)}
        >
          <Star className={cn(size, n <= shown ? 'fill-accent text-accent' : 'text-ink-3')} />
        </button>
      ))}
    </div>
  )
}

/** A popover anchored to its trigger. Closes on outside click or Escape. */
export function Popover({
  trigger,
  children,
  align = 'left',
  className,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode
  children: (close: () => void) => ReactNode
  align?: 'left' | 'right'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // Keep the menu on screen: shift it sideways if it spills over an edge, and
  // open it upwards when there's no room below (the phone tab bar included).
  useLayoutEffect(() => {
    const el = panel.current
    if (!open || !el) return
    el.style.translate = ''
    el.classList.remove('bottom-full', 'mb-2')
    el.classList.add('mt-2')
    const r = el.getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    const margin = 8
    let dx = 0
    if (r.left < margin) dx = margin - r.left
    else if (r.right > vw - margin) dx = vw - margin - r.right
    if (dx) el.style.translate = `${dx}px 0`
    const tabBar = window.matchMedia('(min-width: 1024px)').matches ? 0 : 88
    const below = window.innerHeight - tabBar - r.bottom
    const trigger = ref.current?.getBoundingClientRect()
    if (below < 0 && trigger && trigger.top > r.height + margin) {
      el.classList.remove('mt-2')
      el.classList.add('bottom-full', 'mb-2')
    }
  }, [open])
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={ref} className="relative inline-block">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div
          ref={panel}
          className={cn(
            'absolute z-50 mt-2 max-w-[calc(100vw-1rem)] min-w-48 animate-rise rounded-2xl border border-line-strong bg-surface-2 p-1.5 shadow-xl shadow-black/25',
            align === 'right' ? 'right-0' : 'left-0',
            className,
          )}
          onClick={(e) => e.stopPropagation()}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ children, onClick, active, danger }: { children: ReactNode; onClick: () => void; active?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-hover',
        danger ? 'text-dropped' : 'text-ink',
      )}
    >
      <span className="flex-1">{children}</span>
      {active && <Check className="size-4 text-accent-ink" />}
    </button>
  )
}

/** Status chooser used on cards, the title page and search results. */
export function StatusMenu({
  value,
  onPick,
  trigger,
  align,
}: {
  value?: Status
  onPick: (s: Status) => void
  trigger: (p: { open: boolean; toggle: () => void }) => ReactNode
  align?: 'left' | 'right'
}) {
  return (
    <Popover trigger={trigger} align={align}>
      {(close) =>
        STATUSES.map((s) => (
          <MenuItem
            key={s}
            active={s === value}
            onClick={() => {
              onPick(s)
              close()
            }}
          >
            <span className="flex items-center gap-2.5">
              <span className={cn('size-2 rounded-full', STATUS_TONE[s].dot)} />
              {STATUS_LABEL[s]}
            </span>
          </MenuItem>
        ))
      }
    </Popover>
  )
}

/** Horizontal scroller with arrow buttons on desktop and snap on touch. */
export function Rail({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: 'smooth' })
  return (
    <section className={cn('group/rail', className)}>
      {(title || action) && (
        <div className="mb-3 flex items-end justify-between gap-4 px-4 md:px-8">
          <h2 className="section-title">{title}</h2>
          <div className="flex items-center gap-1">
            {action}
            <button className="icon-btn hidden size-8 md:inline-flex" onClick={() => scroll(-1)} aria-label="Scroll left">
              <ChevronLeft className="size-4" />
            </button>
            <button className="icon-btn hidden size-8 md:inline-flex" onClick={() => scroll(1)} aria-label="Scroll right">
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      )}
      <div ref={ref} className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 md:scroll-px-8 md:gap-4 md:px-8">
        {children}
      </div>
    </section>
  )
}

/** Modal: a bottom sheet on phones, a centred dialog on larger screens. */
export function Sheet({
  open,
  onClose,
  children,
  title,
  wide,
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
  title?: ReactNode
  wide?: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  // Callers pass a new onClose each render; re-running the effect for it would move focus on every keystroke.
  const close = useEffectEvent(onClose)
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('input, button, [tabindex]')?.focus())
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      prev?.focus?.()
    }
  }, [open])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center md:items-center md:p-6" role="dialog" aria-modal="true">
      <div className="absolute inset-0 animate-fade-in bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={panel}
        className={cn(
          'relative flex max-h-[92dvh] w-full animate-rise flex-col overflow-hidden rounded-t-2xl border border-line-strong bg-bg-2 shadow-xl shadow-black/25 md:rounded-2xl',
          wide ? 'md:max-w-3xl' : 'md:max-w-lg',
        )}
      >
        {title !== undefined && (
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
            <h2 className="font-display text-lg font-medium">{title}</h2>
            <button className="icon-btn size-9" onClick={onClose} aria-label="Close">
              <X className="size-4" />
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto pb-safe">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center">
      <div className="mb-4 text-ink-3">{icon}</div>
      <h3 className="font-display text-xl font-medium">{title}</h3>
      {children && <p className="mt-2 text-sm text-ink-2">{children}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-surface p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-lg px-3 py-1.5 text-xs font-medium transition',
            value === o.value ? 'bg-selected text-ink' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
