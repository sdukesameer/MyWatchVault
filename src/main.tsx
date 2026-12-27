import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { ApiError } from './lib/api'
import { reloadWhenAScreenIsGone } from './lib/preload'
import { SyncProvider } from './lib/sync'
import { applyTheme, readTheme } from './lib/theme'
import { ToastProvider } from './components/Toast'
import { UnlockProvider } from './components/Unlock'
import { SearchProvider } from './components/SearchPalette'
import './index.css'

applyTheme(readTheme())

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (n, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && n < 2,
    },
    // Try even when offline: an edit that fails and rolls back beats one that looks saved
    // and is lost when the app closes.
    mutations: { networkMode: 'always' },
  },
})

reloadWhenAScreenIsGone()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <UnlockProvider>
            <SyncProvider>
              <SearchProvider>
                <App />
              </SearchProvider>
            </SyncProvider>
          </UnlockProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
