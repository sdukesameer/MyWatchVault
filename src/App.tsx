import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { Shell } from '@/components/Shell'
import Home from '@/routes/Home'
import Library from '@/routes/Library'
import TitlePage from '@/routes/TitlePage'

// The less-visited screens load on demand.
const Preview = lazy(() => import('@/routes/Preview'))
const Calendar = lazy(() => import('@/routes/Calendar'))
const Discover = lazy(() => import('@/routes/Discover'))
const Stats = lazy(() => import('@/routes/Stats'))
const Settings = lazy(() => import('@/routes/Settings'))

const Spinner = () => (
  <div className="flex min-h-[50vh] items-center justify-center">
    <Loader2 className="size-6 animate-spin text-ink-3" />
  </div>
)

export default function App() {
  return (
    <Shell>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/library" element={<Library />} />
          <Route path="/title/:id" element={<TitlePage />} />
          <Route path="/preview" element={<Preview />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/discover" element={<Discover />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
    </Shell>
  )
}
