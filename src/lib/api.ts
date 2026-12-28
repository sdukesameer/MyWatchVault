import type {
  Candidate,
  Details,
  DiscoverState,
  Kind,
  PushPrefs,
  Session,
  Status,
  SyncReport,
  SyncStatus,
  Title,
  TitlePatch,
} from '@shared/types'

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public body?: Record<string, unknown>,
  ) {
    super(message)
  }
}

const FRIENDLY: Record<string, string> = {
  unauthorized: 'Unlock editing with your passcode first.',
  internal_error: 'Something went wrong on the server.',
  too_many_requests: 'Slow down a little — try again in a minute.',
}

async function request<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init
  let res: Response
  try {
    res = await fetch(path, {
      ...rest,
      credentials: 'same-origin',
      headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...rest.headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    })
  } catch {
    throw new ApiError(0, 'offline', "You're offline — changes need a connection.")
  }
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) {
    const code = String(body.error ?? `http_${res.status}`)
    throw new ApiError(res.status, code, String(body.detail ?? FRIENDLY[code] ?? `Request failed (${res.status})`), body)
  }
  return body as T
}

const qs = (params: Record<string, string | number | null | undefined>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') p.set(k, String(v))
  return p.toString()
}

export type Ref = Pick<Candidate, 'tmdbId' | 'tmdbType' | 'anilistId' | 'tvmazeId' | 'kind'>
const refQuery = (r: Ref) => qs({ tmdbId: r.tmdbId, tmdbType: r.tmdbType, anilistId: r.anilistId, tvmazeId: r.tvmazeId, kind: r.kind })

export const api = {
  session: () => request<Session>('/api/session'),
  login: (passcode: string) => request<Session>('/api/login', { method: 'POST', json: { passcode } }),
  logout: () => request<Session>('/api/logout', { method: 'POST' }),

  titles: () => request<Title[]>('/api/titles'),
  addTitle: (candidate: Partial<Candidate> & { title: string; kind: Kind }, status: Status, rating?: number) =>
    request<Title>('/api/titles', { method: 'POST', json: { candidate, status, rating } }),
  rematch: (id: string, candidate: Candidate) => request<Title>(`/api/titles/${encodeURIComponent(id)}/rematch`, { method: 'POST', json: { candidate } }),
  patchTitle: (id: string, patch: TitlePatch) => request<Title>(`/api/titles/${encodeURIComponent(id)}`, { method: 'PATCH', json: patch }),
  deleteTitle: (id: string) => request<{ deleted: number }>(`/api/titles/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  bulk: (ids: string[], action: 'status' | 'delete' | 'addTag' | 'removeTag', value?: string) =>
    request<{ titles?: Title[]; deleted?: number }>('/api/titles/bulk', { method: 'POST', json: { ids, action, value } }),

  importData: (data: unknown, mode: 'merge' | 'replace') =>
    request<{ added: number; skipped: number }>('/api/import', { method: 'POST', json: { data, mode } }),
  exportUrl: '/api/export',

  search: (q: string, signal?: AbortSignal) => request<Candidate[]>(`/api/catalog/search?${qs({ q })}`, { signal }),
  details: (r: Ref) => request<Details>(`/api/catalog/details?${refQuery(r)}`),
  similar: (r: Ref) => request<Candidate[]>(`/api/catalog/similar?${refQuery(r)}`),
  trending: () => request<{ tmdb: Candidate[]; anime: Candidate[] }>('/api/catalog/trending'),
  identify: (items: { title: string; year?: number | null; kind?: Kind }[]) =>
    request<{ matches: (Candidate | null | 'pending')[] }>('/api/catalog/identify', { method: 'POST', json: { items } }),

  syncStatus: () => request<SyncStatus>('/api/sync'),
  sync: (what: { ids?: string[]; all?: boolean; before?: string; skip?: number }) => request<SyncReport>('/api/sync', { method: 'POST', json: what }),
  clearNews: () => request<{ ok: true }>('/api/sync', { method: 'POST', json: { clearNews: true } }),

  pushKey: () => request<{ publicKey: string }>('/api/push/key'),
  pushSubscribe: (subscription: PushSubscriptionJSON, prefs: PushPrefs) => request<{ ok: true }>('/api/push/subscribe', { method: 'POST', json: { subscription, prefs } }),
  pushUnsubscribe: (endpoint: string) => request<{ ok: true }>('/api/push/unsubscribe', { method: 'POST', json: { endpoint } }),
  pushTest: (endpoint: string) => request<{ ok: true }>('/api/push/test', { method: 'POST', json: { endpoint } }),

  discover: () => request<DiscoverState>('/api/discover'),
  generatePicks: (focus: string) => request<DiscoverState>('/api/discover', { method: 'POST', json: { focus } }),
  resolvePicks: () => request<DiscoverState>('/api/discover/resolve', { method: 'POST' }),
}
