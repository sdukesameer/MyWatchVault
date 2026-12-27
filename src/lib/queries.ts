import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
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

const dropCache = () => localStorage.removeItem(CACHE_KEY)

export const keys = {
  session: ['session'] as const,
  titles: ['titles'] as const,
  syncStatus: ['sync-status'] as const,
}

export function useSession() {
  return useQuery({ queryKey: keys.session, queryFn: api.session, staleTime: 5 * 60_000 })
}

export const useEditor = () => useSession().data?.editor ?? false

const refused = (err: unknown) => err instanceof ApiError && err.status === 401

/** `signal` tells an answer that was overtaken, by an edit or by locking: it must not reach the saved copy. */
export async function loadTitles(signal: AbortSignal): Promise<Title[]> {
  try {
    const titles = await api.titles()
    if (!signal.aborted) writeCache(titles)
    return titles
  } catch (err) {
    if (refused(err)) dropCache()
    throw err
  }
}

export function useTitles() {
  const { data, error, fetchStatus, isFetching, refetch } = useQuery({
    queryKey: keys.titles,
    queryFn: ({ signal }) => loadTitles(signal),
    initialData: readCache,
    // Cached data is shown at once but always revalidated on start.
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  })
  // A vault that needs the passcode is not shown from an older copy.
  return { data: refused(error) ? undefined : data, error, fetchStatus, isFetching, refetch }
}

export function useTitle(id: string | undefined) {
  const { data, ...rest } = useTitles()
  return { ...rest, data: data?.find((t) => t.id === id) }
}

function setTitles(qc: QueryClient, fn: (ts: Title[]) => Title[]) {
  const next = fn(qc.getQueryData<Title[]>(keys.titles) ?? [])
  qc.setQueryData(keys.titles, next)
  writeCache(next)
}

function useSetTitles() {
  const qc = useQueryClient()
  return (fn: (ts: Title[]) => Title[]) => setTitles(qc, fn)
}

/** Re-links a title to another catalogue entry; your progress, rating and notes stay. */
export function useRematch() {
  const setTitles = useSetTitles()
  return useMutation({
    mutationFn: ({ id, candidate }: { id: string; candidate: Candidate }) => api.rematch(id, candidate),
    onSuccess: (t) => setTitles((ts) => ts.map((x) => (x.id === t.id ? t : x))),
  })
}

type Edit = { id: string; patch: TitlePatch }
const WRITE_KEY = ['title-write']
const EDIT_KEY = [...WRITE_KEY, 'edit']

/** Vaults whose refresh was stopped by a write, and still has to happen. */
const interrupted = new WeakSet<QueryClient>()

/** A refresh already on its way holds the title as it was before the write, and would undo it on screen. */
async function pauseRefresh(qc: QueryClient) {
  if (qc.isFetching({ queryKey: keys.titles })) interrupted.add(qc)
  await qc.cancelQueries({ queryKey: keys.titles })
}

/** Runs the stopped refresh again once the last write is done. */
function resumeRefresh(qc: QueryClient) {
  if (qc.isMutating({ mutationKey: WRITE_KEY }) > 1 || !interrupted.delete(qc)) return
  void qc.invalidateQueries({ queryKey: keys.titles })
}

/**
 * Optimistic edit: the UI changes immediately and rolls back if the server refuses.
 *
 * While more edits of the same title wait, an answer only updates what is known to be saved. Showing
 * it would undo the later taps on screen, and the next tap would then count from the older number.
 */
export function editMutation(qc: QueryClient, send: (e: Edit) => Promise<Title>, onFail: (err: unknown) => void) {
  const saved = new Map<string, Title>()
  const show = (t: Title) => setTitles(qc, (ts) => ts.map((x) => (x.id === t.id ? t : x)))
  const moreWaiting = (id: string) =>
    qc.isMutating({ mutationKey: EDIT_KEY, predicate: (m) => (m.state.variables as Edit | undefined)?.id === id }) > 1
  return {
    mutationKey: EDIT_KEY,
    mutationFn: send,
    // Edits run one at a time, so "+1 then Undo" can never land out of order.
    scope: { id: 'title-edits' },
    onMutate: async ({ id, patch }: Edit) => {
      const before = qc.getQueryData<Title[]>(keys.titles)?.find((t) => t.id === id)
      if (before && !saved.has(id)) saved.set(id, before)
      await pauseRefresh(qc)
      setTitles(qc, (ts) => ts.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t)))
    },
    onSuccess: (title: Title, { id }: Edit) => {
      if (moreWaiting(id)) return void saved.set(id, title)
      saved.delete(id)
      show(title)
    },
    onError: (err: unknown, { id }: Edit) => {
      onFail(err)
      if (moreWaiting(id)) return
      const last = saved.get(id)
      saved.delete(id)
      if (last) show(last)
    },
    onSettled: () => resumeRefresh(qc),
  }
}

const editors = new WeakMap<QueryClient, ReturnType<typeof editMutation>>()

export function useUpdateTitle() {
  const qc = useQueryClient()
  const toast = useToast()
  // One per client, not per component: a card and the title page can edit the same title.
  let edit = editors.get(qc)
  if (!edit) {
    edit = editMutation(
      qc,
      ({ id, patch }) => api.patchTitle(id, patch),
      (err) => toast(err instanceof ApiError ? err.message : 'Could not save that change', { tone: 'error' }),
    )
    editors.set(qc, edit)
  }
  return useMutation(edit)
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
    mutationKey: [...WRITE_KEY, 'delete'],
    mutationFn: (id: string) => api.deleteTitle(id),
    onMutate: async (id) => {
      const removed = qc.getQueryData<Title[]>(keys.titles)?.find((t) => t.id === id)
      await pauseRefresh(qc)
      setTitles((ts) => ts.filter((t) => t.id !== id))
      return { removed }
    },
    onError: (err, id, ctx) => {
      const removed = ctx?.removed
      if (removed) setTitles((ts) => (ts.some((t) => t.id === id) ? ts : [removed, ...ts]))
      toast(err instanceof ApiError ? err.message : 'Could not remove it', { tone: 'error' })
    },
    onSettled: () => resumeRefresh(qc),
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

/** Makes this device read-only again. */
export function useLock() {
  const qc = useQueryClient()
  const toast = useToast()
  return async () => {
    try {
      qc.setQueryData(keys.session, await api.logout())
      // Re-fetch as a visitor, so private notes leave this device.
      dropCache()
      void qc.invalidateQueries({ queryKey: keys.titles })
      toast('Locked. This device is read-only now')
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not lock this device', { tone: 'error' })
    }
  }
}
