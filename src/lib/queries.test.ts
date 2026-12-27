import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Title, TitlePatch } from '@shared/types'
import { toTitle } from '@shared/normalize'
import { editMutation, keys, loadTitles } from './queries'

const base = toTitle({ id: 'a', title: 'Show', kind: 'series', status: 'watching', rating: 1 }, '2026-12-18T10:00:00.000Z')!
type Edit = { id: string; patch: TitlePatch }

/** A vault whose server answers only when told to. */
function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { networkMode: 'always' } } })
  qc.setQueryData(keys.titles, [base])
  const calls: { answer: (t: Title) => void; refuse: () => void }[] = []
  const send = (_: Edit) => new Promise<Title>((ok, no) => calls.push({ answer: ok, refuse: () => no(new Error('no')) }))
  const onFail = vi.fn()
  const options = editMutation(qc, send, onFail)
  const rate = (rating: number) => void new MutationObserver(qc, options).mutate({ id: 'a', patch: { rating } }).catch(() => {})
  const shown = () => qc.getQueryData<Title[]>(keys.titles)![0].rating
  const sent = (n: number) => vi.waitFor(() => expect(calls).toHaveLength(n))
  return { qc, calls, onFail, rate, shown, sent }
}

describe('the saved copy', () => {
  afterEach(() => void vi.unstubAllGlobals())
  const stub = (status: number, body: unknown) => {
    const store = new Map([['wv2_titles', 'old']])
    vi.stubGlobal('localStorage', { setItem: (k: string, v: string) => store.set(k, v), getItem: (k: string) => store.get(k) ?? null, removeItem: (k: string) => store.delete(k) })
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }))
    return store
  }

  it('is written by a current answer only', async () => {
    const store = stub(200, [base])
    await loadTitles(AbortSignal.abort())
    expect(store.get('wv2_titles')).toBe('old')
    await loadTitles(new AbortController().signal)
    expect(store.get('wv2_titles')).toContain('Show')
  })

  it('goes when the vault asks for the passcode', async () => {
    const store = stub(401, { error: 'unauthorized' })
    await expect(loadTitles(new AbortController().signal)).rejects.toMatchObject({ status: 401 })
    expect(store.size).toBe(0)
  })
})

describe('quick edits of the same title', () => {
  it('a slow answer to the first does not undo the second on screen', async () => {
    const { calls, rate, shown, sent } = setup()
    rate(2)
    rate(3)
    await sent(1)
    await vi.waitFor(() => expect(shown()).toBe(3))
    calls[0].answer({ ...base, rating: 2 })
    await sent(2)
    expect(shown()).toBe(3)
    calls[1].answer({ ...base, rating: 3 })
    await vi.waitFor(() => expect(shown()).toBe(3))
  })

  it('when all of them fail, goes back to what was saved', async () => {
    const { calls, onFail, rate, shown, sent } = setup()
    rate(2)
    rate(3)
    await sent(1)
    calls[0].refuse()
    await sent(2)
    calls[1].refuse()
    await vi.waitFor(() => expect(shown()).toBe(1))
    expect(onFail).toHaveBeenCalledTimes(2)
  })

  it('a refresh stopped by an edit runs again afterwards', async () => {
    const { qc, calls, rate, shown, sent } = setup()
    const fetches: ((ts: Title[]) => void)[] = []
    const observer = new QueryObserver<Title[]>(qc, { queryKey: keys.titles, queryFn: () => new Promise((ok) => fetches.push(ok)) })
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(fetches).toHaveLength(1))
    rate(2)
    await sent(1)
    calls[0].answer({ ...base, rating: 2 })
    await vi.waitFor(() => expect(fetches).toHaveLength(2))
    fetches[1]([{ ...base, rating: 2 }, { ...base, id: 'b' }])
    await vi.waitFor(() => expect(qc.getQueryData<Title[]>(keys.titles)).toHaveLength(2))
    expect(shown()).toBe(2)
    stop()
  })

  it('when only the last fails, keeps the one that was saved', async () => {
    const { calls, rate, shown, sent } = setup()
    rate(2)
    rate(3)
    await sent(1)
    calls[0].answer({ ...base, rating: 2 })
    await sent(2)
    calls[1].refuse()
    await vi.waitFor(() => expect(shown()).toBe(2))
  })
})
