import { lazy, Suspense, useEffect } from 'react'
import { Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { KeyRound, Loader2, RefreshCw, WifiOff } from 'lucide-react'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Shell } from '@/components/Shell'
import { Empty } from '@/components/ui'
import { useUnlock } from '@/components/Unlock'
import { ApiError } from '@/lib/api'
import { loadInBackground } from '@/lib/preload'
import { useTitles } from '@/lib/queries'
import Home from '@/routes/Home'
import Library from '@/routes/Library'
import TitlePage from '@/routes/TitlePage'

// The less-visited screens load on demand.
const screens = {
  Preview: () => import('@/routes/Preview'),
  Calendar: () => import('@/routes/Calendar'),
  Discover: () => import('@/routes/Discover'),
  Stats: () => import('@/routes/Stats'),
  Settings: () => import('@/routes/Settings'),
}
const Preview = lazy(screens.Preview)
const Calendar = lazy(screens.Calendar)
const Discover = lazy(screens.Discover)
const Stats = lazy(screens.Stats)
const Settings = lazy(screens.Settings)

const Spinner = () => (
  <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-label="Loading">
    <Loader2 className="size-6 animate-spin text-ink-3" />
  </div>
)

/** Screens built from the vault wait for it, so "couldn't load" is never shown as "empty". */
function NeedsVault() {
  const { data, error, fetchStatus, refetch } = useTitles()
  const { openUnlock } = useUnlock()
  if (data) return <Outlet />
  if (!error && fetchStatus !== 'paused') return <Spinner />
  const locked = error instanceof ApiError && error.status === 401
  return (
    <div className="pt-20 lg:pt-10" role="alert">
      {locked ? (
        <Empty
          icon={<KeyRound className="size-7" />}
          title="This vault is private"
          action={<button className="btn-primary" onClick={openUnlock}>Unlock</button>}
        >
          Enter the passcode to see it.
        </Empty>
      ) : (
        <Empty
          icon={<WifiOff className="size-7" />}
          title="Couldn't load your vault"
          action={
            <button className="btn-primary" onClick={() => void refetch()}>
              <RefreshCw className="size-4" /> Try again
            </button>
          }
        >
          {fetchStatus === 'paused' ? "You're offline." : "The server didn't answer."} Nothing has been lost.
        </Empty>
      )}
    </div>
  )
}

export default function App() {
  const { pathname } = useLocation()
  useEffect(() => {
    const id = setTimeout(() => void loadInBackground(Object.values(screens)), 3000)
    return () => clearTimeout(id)
  }, [])
  return (
    <Shell>
      <ErrorBoundary key={pathname}>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route element={<NeedsVault />}>
              <Route path="/" element={<Home />} />
              <Route path="/library" element={<Library />} />
              <Route path="/title/:id" element={<TitlePage />} />
              <Route path="/calendar" element={<Calendar />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="*" element={<Home />} />
            </Route>
            <Route path="/preview" element={<Preview />} />
            <Route path="/discover" element={<Discover />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Shell>
  )
}
