import { createContext, useCallback, useContext, useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, Loader2 } from 'lucide-react'
import { ApiError, api } from '@/lib/api'
import { keys, useSession } from '@/lib/queries'
import { Sheet } from './ui'
import { useToast } from './Toast'

const Ctx = createContext<{ requestEdit: () => boolean; openUnlock: () => void }>({ requestEdit: () => false, openUnlock: () => {} })

/**
 * Anything that changes the vault calls `requestEdit()` first: true when the
 * session may edit, otherwise it opens the passcode sheet and returns false.
 */
export function UnlockProvider({ children }: { children: ReactNode }) {
  const session = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [passcode, setPasscode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const openUnlock = useCallback(() => {
    setError('')
    setPasscode('')
    setOpen(true)
  }, [])

  const requestEdit = useCallback(() => {
    if (session.data?.editor) return true
    if (session.data?.canLogin === false) {
      toast('This vault is read-only.', { tone: 'info' })
      return false
    }
    openUnlock()
    return false
  }, [session.data, openUnlock, toast])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!passcode) return
    setBusy(true)
    setError('')
    try {
      const s = await api.login(passcode)
      qc.setQueryData(keys.session, s)
      // Notes are only sent to the owner: fetch them now.
      void qc.invalidateQueries({ queryKey: keys.titles })
      setOpen(false)
      toast('Editing unlocked on this device', { tone: 'success' })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not unlock')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Ctx.Provider value={{ requestEdit, openUnlock }}>
      {children}
      <Sheet open={open} onClose={() => setOpen(false)} label="Unlock editing">
        <form onSubmit={submit} className="p-6 md:p-8">
          <div className="mb-5 flex size-12 items-center justify-center rounded-xl bg-selected text-ink-2">
            <KeyRound className="size-5" />
          </div>
          <h2 className="font-display text-2xl font-medium">Unlock editing</h2>
          <p className="mt-1.5 text-sm text-ink-2">
            Anyone can browse this vault. Enter your passcode to track, rate and add titles — this device stays unlocked for 30 days.
          </p>
          <input
            type="password"
            autoComplete="current-password"
            className="input mt-6"
            placeholder="Passcode"
            aria-label="Passcode"
            enterKeyHint="go"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            aria-invalid={Boolean(error)}
          />
          {error && <p className="mt-2 text-sm text-dropped" role="alert">{error}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => setOpen(false)}>
              Not now
            </button>
            <button className="btn-primary" disabled={busy || !passcode}>
              {busy && <Loader2 className="size-4 animate-spin" />} Unlock
            </button>
          </div>
        </form>
      </Sheet>
    </Ctx.Provider>
  )
}

export const useUnlock = () => useContext(Ctx)
