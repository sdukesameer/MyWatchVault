import type { ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { CalendarDays, ChartNoAxesColumn, Compass, House, LibraryBig, Lock, LockOpen, RefreshCw, Search, Settings } from 'lucide-react'
import { ago } from '@/lib/format'
import { useLock, useSession, useSyncStatus } from '@/lib/queries'
import { usePageTitle, useScrollMemory } from '@/lib/scroll'
import { useSync } from '@/lib/sync'
import { useSearchPalette } from './SearchPalette'
import { useUnlock } from './Unlock'
import { Popover, MenuItem } from './ui'
import { cn } from '@/lib/cn'

const NAV = [
  { to: '/', label: 'Home', icon: House, end: true },
  { to: '/library', label: 'Library', icon: LibraryBig },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/discover', label: 'Discover', icon: Compass },
  { to: '/stats', label: 'Stats', icon: ChartNoAxesColumn },
  { to: '/settings', label: 'Settings', icon: Settings },
]

/** `compact` drops the name on phones, to make room beside it. */
export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-art-accent" />
        <path d="M12 10v12l10-6z" className="fill-on-accent" />
      </svg>
      <span className={cn('font-display text-lg font-medium', compact && 'max-sm:sr-only')}>WatchVault</span>
    </div>
  )
}

function SyncIndicator() {
  const sync = useSync()
  const status = useSyncStatus()
  const editor = useSession().data?.editor
  const label = sync.running
    ? `Checking ${sync.progress || 'for new episodes'}`
    : `Synced ${ago(status.data?.lastSync)}`
  return (
    <button
      className={cn('icon-btn', sync.progress && 'w-auto gap-1.5 px-2 disabled:opacity-100')}
      title={editor && !sync.running ? `${label} — click to sync now` : label}
      aria-label={label}
      disabled={!editor || sync.running}
      onClick={() => void sync.run()}
    >
      <RefreshCw className={cn('size-[18px]', sync.running && 'animate-spin text-accent-ink')} />
      {sync.progress && <span className="text-xs text-ink-3 tabular-nums">{sync.progress}</span>}
    </button>
  )
}

function LockButton() {
  const session = useSession()
  const { openUnlock } = useUnlock()
  const lock = useLock()
  if (!session.data?.canLogin) return null
  if (!session.data.editor)
    return (
      <button className="icon-btn" onClick={openUnlock} title="Unlock editing" aria-label="Unlock editing">
        <Lock className="size-[18px]" />
      </button>
    )
  return (
    <Popover
      align="right"
      trigger={({ open, toggle }) => (
        <button className="icon-btn text-completed" onClick={toggle} aria-expanded={open} title="Editing unlocked" aria-label="Editing unlocked">
          <LockOpen className="size-[18px]" />
        </button>
      )}
    >
      {(close) => (
        <MenuItem
          onClick={() => {
            close()
            void lock()
          }}
        >
          Lock this device
        </MenuItem>
      )}
    </Popover>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const openSearch = useSearchPalette()
  const { pathname } = useLocation()
  const sync = useSync()
  useScrollMemory()
  usePageTitle(NAV.find((n) => n.to === pathname)?.label)
  const immersive = pathname.startsWith('/title/') || pathname.startsWith('/preview') || pathname === '/'

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-line bg-bg-2 px-3 py-5 lg:flex">
        <Logo className="px-3" />
        <button onClick={() => openSearch()} aria-label="Search or add" className="mt-6 flex h-10 items-center gap-3 rounded-xl border border-line bg-surface px-3 text-sm text-ink-3 transition hover:border-line-strong hover:text-ink-2">
          <Search className="size-4" /> <span className="flex-1 text-left">Search</span>
          <kbd className="rounded-md border border-line px-1.5 text-[11px]">Ctrl K</kbd>
        </button>
        <nav className="mt-6 flex flex-col gap-0.5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex h-9 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors',
                  isActive ? 'bg-selected text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={cn('size-[18px]', isActive && 'text-accent-ink')} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex items-center justify-between px-1">
          <SyncIndicator />
          <LockButton />
        </div>
      </aside>

      {/* Mobile / tablet top bar */}
      <header
        className={cn(
          'sticky top-0 z-40 flex items-center justify-between gap-2 px-4 pt-safe lg:hidden',
          immersive ? 'fixed inset-x-0 bg-gradient-to-b from-bg/85 to-transparent' : 'glass border-b border-line',
        )}
      >
        <div className="flex h-14 items-center">
          <Logo compact={Boolean(sync.progress)} />
        </div>
        <div className="flex items-center">
          <SyncIndicator />
          <LockButton />
          <NavLink to="/stats" className="icon-btn" aria-label="Stats">
            <ChartNoAxesColumn className="size-[18px]" />
          </NavLink>
          <NavLink to="/settings" className="icon-btn" aria-label="Settings">
            <Settings className="size-[18px]" />
          </NavLink>
        </div>
      </header>

      <main className="pb-28 lg:pb-12 lg:pl-60">{children}</main>

      {/* Mobile bottom tabs */}
      <nav className="glass fixed inset-x-0 bottom-0 z-40 border-t border-line pb-safe lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 items-center px-2 pt-1.5">
          {NAV.slice(0, 2).map((n) => (
            <Tab key={n.to} {...n} />
          ))}
          <div className="flex justify-center">
            <button
              onClick={() => openSearch()}
              className="-mt-6 flex size-14 items-center justify-center rounded-2xl bg-accent text-on-accent transition active:scale-95"
              aria-label="Search or add"
            >
              <Search className="size-6" />
            </button>
          </div>
          {NAV.slice(2, 4).map((n) => (
            <Tab key={n.to} {...n} />
          ))}
        </div>
      </nav>
    </div>
  )
}

function Tab({ to, label, icon: Icon, end }: (typeof NAV)[number]) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => cn('flex flex-col items-center gap-1 py-1.5 text-[11px] font-medium transition-opacity active:opacity-60', isActive ? 'text-ink' : 'text-ink-3')}>
      {({ isActive }) => (
        <>
          <Icon className={cn('size-[22px]', isActive && 'text-accent-ink')} />
          {label}
        </>
      )}
    </NavLink>
  )
}
