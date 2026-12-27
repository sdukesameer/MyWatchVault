import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'

type Tone = 'info' | 'success' | 'error'
interface ToastItem {
  id: number
  message: string
  tone: Tone
  action?: { label: string; onClick: () => void }
}
interface Options {
  tone?: Tone
  action?: { label: string; onClick: () => void }
  duration?: number
}

const Ctx = createContext<(message: string, opts?: Options) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), [])

  const toast = useCallback(
    (message: string, opts: Options = {}) => {
      const id = nextId.current++
      // Newest replaces the oldest past three, so a burst never buries the screen.
      setItems((xs) => [...xs.slice(-2), { id, message, tone: opts.tone ?? 'info', action: opts.action }])
      window.setTimeout(() => dismiss(id), opts.duration ?? (opts.action ? 6000 : 3500))
    },
    [dismiss],
  )

  const value = useMemo(() => toast, [toast])
  return (
    <Ctx.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[100] flex flex-col items-center gap-2 px-4 lg:bottom-6"
        aria-live="polite"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex max-w-md animate-rise items-center gap-3 rounded-2xl border border-line-strong bg-surface-2 py-2.5 pr-2 pl-3.5 text-sm shadow-xl shadow-black/25"
          >
            {t.tone === 'success' ? (
              <CheckCircle2 className="size-4 shrink-0 text-completed" />
            ) : t.tone === 'error' ? (
              <TriangleAlert className="size-4 shrink-0 text-dropped" />
            ) : (
              <Info className="size-4 shrink-0 text-ink-3" />
            )}
            <span className="min-w-0 flex-1 wrap-anywhere">{t.message}</span>
            {t.action && (
              <button
                className="rounded-lg px-2.5 py-1 text-xs font-medium text-accent-ink hover:bg-hover"
                onClick={() => {
                  t.action!.onClick()
                  dismiss(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
            <button className="rounded-lg p-1 text-ink-3 hover:text-ink" onClick={() => dismiss(t.id)} aria-label="Dismiss">
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export const useToast = () => useContext(Ctx)
