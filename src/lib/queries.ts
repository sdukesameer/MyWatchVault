import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Candidate, Kind, Status, Title, TitlePatch } from '@shared/types'
import { ApiError, api } from './api'
import { useToast } from '@/components/Toast'

const CACHE_KEY = 'wv2_titles'

/** Last known vault, so the app paints instantly and still opens offline. */
function readCache(): Title[] | undefined {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    const parsed = raw ? JSON.parse(raw) : undefined
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}
function writeCache(titles: Title[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(titles))
  } catch {
    /* quota: the cache is an optimisation only */
  }
}

export const keys = {
  session: ['session'] as const,
  titles: ['titles'] as const,
  syncStatus: ['sync-status'] as const,
}

export function useSession() {
  return useQuery({ queryKey: keys.session, queryFn: api.session, staleTime: 5 * 60_000 })
}

export const useEditor = () => useSession().data?.editor ?? false

export function useTitles() {
  return useQuery({
    queryKey: keys.titles,
    queryFn: async () => {
      const titles = await api.titles()
      writeCache(titles)
      return titles
    },
    initialData: readCache,
    // Cached data is shown at once but always revalidated on start.
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  })
}

export function useTitle(id: string | undefined) {
  const { data, ...rest } = useTitles()
  return { ...rest, data: data?.find((t) => t.id === id) }
}

function useSetTitles() {
  const qc = useQueryClient()
  return (fn: (ts: Title[]) => Title[]) => {
    const next = fn(qc.getQueryData<Title[]>(keys.titles) ?? [])
    qc.setQueryData(keys.titles, next)
    writeCache(next)
  }
}

/** Re-links a title to another catalogue entry; your progress, rating and notes stay. */
export function useRematch() {
  const setTitles = useSetTitles()
  return useMutation({
    mutationFn: ({ id, candidate }: { id: string; candidate: Candidate }) => api.rematch(id, candidate),
    onSuccess: (t) => setTitles((ts) => ts.map((x) => (x.id === t.id ? t : x))),
  })
}

/** Optimistic edit: the UI changes immediately and rolls back if the server refuses. */
export function useUpdateTitle() {
  const qc = useQueryClient()
  const setTitles = useSetTitles()
  const toast = useToast()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TitlePatch }) => api.patchTitle(id, patch),
    // Edits run one at a time, so "+1 then Undo" can never land out of order.
    scope: { id: 'title-edits' },
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: keys.titles })
      const before = qc.getQueryData<Title[]>(keys.titles)
      setTitles((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t)))
      return { before }
    },
    onError: (err, { id }, ctx) => {
      const before = ctx?.before?.find((t) => t.id === id)
      if (before) setTitles((ts) => ts.map((t) => (t.id === id ? before : t)))
      toast(err instanceof ApiError ? err.message : 'Could not save that change', { tone: 'error' })
    },
    onSuccess: (title) => setTitles((ts) => ts.map((t) => (t.id === title.id ? title : t))),
  })
}

export function useAddTitle() {
  const setTitles = useSetTitles()
  const toast = useToast()
  return useMutation({
    mutationFn: ({ candidate, status, rating }: { candidate: Partial<Candidate> & { title: string; kind: Kind }; status: Status; rating?: number }) =>
      api.addTitle(candidate, status, rating),
    onSuccess: (title) => {
      setTitles((ts) => [title, ...ts.filter((t) => t.id !== title.id)])
      toast(`Added “${title.title}”`, { tone: 'success' })
    },
    onError: (err) => toast(err instanceof ApiError ? err.message : 'Could not add that title', { tone: 'error' }),
  })
}

export function useDeleteTitle() {
  const qc = useQueryClient()
  const setTitles = useSetTitles()
  const toast = useToast()
  return useMutation({
    mutationFn: (id: string) => api.deleteTitle(id),
    onMutate: (id) => {
      const before = qc.getQueryData<Title[]>(keys.titles)
      setTitles((ts) => ts.filter((t) => t.id !== id))
      return { before }
    },
    onError: (err, _id, ctx) => {
      const { before } = ctx ?? {}
      if (before) setTitles(() => before)
      toast(err instanceof ApiError ? err.message : 'Could not remove it', { tone: 'error' })
    },
  })
}

export function useBulk() {
  const qc = useQueryClient()
  const setTitles = useSetTitles()
  const toast = useToast()
  return useMutation({
    mutationFn: ({ ids, action, value }: { ids: string[]; action: 'status' | 'delete' | 'addTag' | 'removeTag'; value?: string }) =>
      api.bulk(ids, action, value),
    onSuccess: (res, { ids, action }) => {
      if (action === 'delete') setTitles((ts) => ts.filter((t) => !ids.includes(t.id)))
      else if (res.titles) {
        const byId = new Map(res.titles.map((t) => [t.id, t]))
        setTitles((ts) => ts.map((t) => byId.get(t.id) ?? t))
      }
      toast(`Updated ${ids.length} title${ids.length === 1 ? '' : 's'}`, { tone: 'success' })
    },
    onError: (err) => {
      qc.invalidateQueries({ queryKey: keys.titles })
      toast(err instanceof ApiError ? err.message : 'Bulk change failed', { tone: 'error' })
    },
  })
}

export function useSyncStatus() {
  return useQuery({ queryKey: keys.syncStatus, queryFn: api.syncStatus, staleTime: 60_000 })
}
