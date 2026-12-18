import { useEffect, useId, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { CalendarDays, ChartNoAxesColumn, Compass, House, LibraryBig, Lock, LockOpen, RefreshCw, Search, Settings } from 'lucide-react'
import { api } from '@/lib/api'
import { ago } from '@/lib/format'
import { keys, useSession, useSyncStatus } from '@/lib/queries'
import { useSync } from '@/lib/sync'
import { useSearchPalette } from './SearchPalette'
import { useUnlock } from './Unlock'
import { Popover, MenuItem } from './ui'
import { useToast } from './Toast'
import { cn } from '@/lib/cn'

const NAV = [
  { to: '/', label: 'Home', icon: House, end: true },
  { to: '/library', label: 'Library', icon: LibraryBig },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/discover', label: 'Discover', icon: Compass },
  { to: '/stats', label: 'Stats', icon: ChartNoAxesColumn },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function Logo({ className }: { className?: string }) {
  const gid = 'wv-g' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8b5cf6" />
            <stop offset="1" stopColor="#ec4899" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill={`url(#${gid})`} />
        <path d="M12 10.5v11l9-5.5z" fill="white" />
      </svg>
      <span className="font-display text-lg font-bold tracking-tight">
        Watch<span className="text-gradient">Vault</span>
      </span>
    </div>
  )
}

function SyncIndicator() {
  const sync = useSync()
  const status = useSyncStatus()
  const editor = useSession().data?.editor
  const label = sync.running
    ? `Syncing… ${sync.checked} checked${sync.remaining ? `, ${sync.remaining} to go` : ''}`
    : `Synced ${ago(status.data?.lastSync)}`
  return (
    <button
      className="icon-btn"
      title={editor ? `${label} — click to sync now` : label}
      aria-label={label}
      disabled={!editor || sync.running}
      onClick={() => void sync.run()}
    >
      <RefreshCw className={cn('size-[18px]', sync.running && 'animate-spin text-accent-ink')} />
    </button>
  )
}

function LockButton() {
  const session = useSession()
  const { openUnlock } = useUnlock()
  const qc = useQueryClient()
  const toast = useToast()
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
      trigger={({ toggle }) => (
        <button className="icon-btn text-completed" onClick={toggle} title="Editing unlocked" aria-label="Editing unlocked">
          <LockOpen className="size-[18px]" />
        </button>
      )}
    >
      {(close) => (
        <MenuItem
          onClick={async () => {
            close()
            qc.setQueryData(keys.session, await api.logout())
            // Re-fetch as a visitor, so private notes leave this device's cache.
            void qc.invalidateQueries({ queryKey: keys.titles })
            toast('Locked — this device is read-only now')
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
  useEffect(() => { window.scrollTo({ top: 0 }) }, [pathname])
  const immersive = pathname.startsWith('/title/') || pathname.startsWith('/preview') || pathname === '/'

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-line bg-bg-2/80 px-3 py-5 backdrop-blur-xl lg:flex">
        <Logo className="px-3" />
        <button onClick={() => openSearch()} className="mt-6 flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink-3 transition hover:border-line-strong hover:text-ink-2">
          <Search className="size-4" /> <span className="flex-1 text-left">Search or add…</span>
          <kbd className="rounded-md border border-line px-1.5 text-[10px]">Ctrl K</kbd>
        </button>
        <nav className="mt-6 flex flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                  isActive ? 'bg-white/[0.07] text-ink shadow-inner' : 'text-ink-2 hover:bg-white/[0.04] hover:text-ink',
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
          <Logo />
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
              className="-mt-6 flex size-14 items-center justify-center rounded-2xl bg-brand text-white shadow-xl shadow-accent/40 transition active:scale-95"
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
    <NavLink to={to} end={end} className={({ isActive }) => cn('flex flex-col items-center gap-1 py-1.5 text-[10px] font-medium', isActive ? 'text-ink' : 'text-ink-3')}>
      {({ isActive }) => (
        <>
          <Icon className={cn('size-[22px]', isActive && 'text-accent-ink')} strokeWidth={isActive ? 2.4 : 2} />
          {label}
        </>
      )}
    </NavLink>
  )
}
