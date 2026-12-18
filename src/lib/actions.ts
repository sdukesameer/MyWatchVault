import { useCallback } from 'react'
import type { Status, Title, TitlePatch } from '@shared/types'
import { applyStatus, bumpEpisode, episodeLabel, nextUp } from '@shared/progress'
import { useToast } from '@/components/Toast'
import { useUnlock } from '@/components/Unlock'
import { STATUS_LABEL } from './format'
import { useUpdateTitle } from './queries'

const now = () => new Date().toISOString()

/** The edit primitives every screen uses, each gated on the editor session. */
export function useTitleActions() {
  const update = useUpdateTitle()
  const toast = useToast()
  const { requestEdit } = useUnlock()

  const patch = useCallback(
    (t: Title, p: TitlePatch) => {
      if (!requestEdit()) return false
      update.mutate({ id: t.id, patch: p })
      return true
    },
    [requestEdit, update],
  )

  /** +1 episode, with Undo. */
  const watchNext = useCallback(
    (t: Title) => {
      if (!requestEdit()) return
      const next = nextUp(t)
      const p = bumpEpisode(t, now())
      if (!next || !p) {
        toast('You are caught up — nothing new has aired yet', { tone: 'info' })
        return
      }
      const before: TitlePatch = { seasons: t.seasons, status: t.status, completedAt: t.completedAt, hasNew: t.hasNew }
      update.mutate({ id: t.id, patch: p })
      toast(p.status === 'completed' && t.status !== 'completed' ? `Finished “${t.title}” 🎉` : `${t.title} — watched ${episodeLabel(next)}`, {
        tone: 'success',
        action: { label: 'Undo', onClick: () => update.mutate({ id: t.id, patch: before }) },
      })
    },
    [requestEdit, toast, update],
  )

  const setStatus = useCallback(
    (t: Title, status: Status) => {
      if (status === t.status) return
      if (!requestEdit()) return
      const before: TitlePatch = { seasons: t.seasons, status: t.status, completedAt: t.completedAt, hasNew: t.hasNew }
      update.mutate({ id: t.id, patch: applyStatus(t, status, now()) })
      toast(`Moved to ${STATUS_LABEL[status]}`, {
        tone: 'success',
        action: { label: 'Undo', onClick: () => update.mutate({ id: t.id, patch: before }) },
      })
    },
    [requestEdit, toast, update],
  )

  const rate = useCallback((t: Title, rating: number) => patch(t, { rating }), [patch])

  return { patch, watchNext, setStatus, rate, requestEdit }
}
