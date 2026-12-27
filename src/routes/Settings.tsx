import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, BellOff, Check, Download, FileJson, FileSpreadsheet, History, KeyRound, ListPlus, Loader2, Lock, Moon, RefreshCw, Send, Share, Sun, SunMoon, Upload, X } from 'lucide-react'
import type { Candidate, PushPrefs, Status, Title } from '@shared/types'
import { STATUSES } from '@shared/types'
import { Poster } from '@/components/Poster'
import { useToast } from '@/components/Toast'
import { useUnlock } from '@/components/Unlock'
import { Segmented } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
import { rowsFromCSV, rowsFromList, toCSV, type ImportRow } from '@/lib/csv'
import { KIND_LABEL, STATUS_LABEL, ago } from '@/lib/format'
import { keys, useSession, useSyncStatus, useTitles } from '@/lib/queries'
import { useSync } from '@/lib/sync'
import { useTheme } from '@/lib/theme'
import { currentSubscription, disablePush, enablePush, pushSupport, savedPrefs, updatePush } from '@/lib/push'
import { cn } from '@/lib/cn'

function Section({ id, icon, title, desc, children }: { id?: string; icon: ReactNode; title: string; desc?: string; children: ReactNode }) {
  return (
    <section id={id} className="card scroll-mt-20 p-5 md:p-6">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-7 shrink-0 items-center text-ink-3">{icon}</div>
        <div>
          <h2 className="font-display text-lg font-medium">{title}</h2>
          {desc && <p className="mt-0.5 text-sm text-ink-3">{desc}</p>}
        </div>
      </div>
      {children}
    </section>
  )
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const LEAD_OPTIONS: { value: string; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: '0', label: 'On air' },
  { value: '15', label: '15 min before' },
  { value: '60', label: '1 h before' },
]

function Notifications() {
  const toast = useToast()
  const support = useMemo(() => pushSupport(), [])
  const [sub, setSub] = useState<PushSubscription | null>(null)
  const [checked, setChecked] = useState(false)
  const [prefs, setPrefs] = useState<PushPrefs>(savedPrefs)
  const [busy, setBusy] = useState<'' | 'on' | 'off' | 'test' | 'save'>('')
  const blocked = support === 'ok' && Notification.permission === 'denied'

  useEffect(() => {
    void currentSubscription().then((s) => {
      setSub(s)
      setChecked(true)
    })
  }, [])

  const fail = (err: unknown) => toast(err instanceof Error ? err.message : 'Something went wrong', { tone: 'error' })

  async function turnOn() {
    setBusy('on')
    try {
      setSub(await enablePush(prefs))
      toast('Notifications are on for this device', { tone: 'success' })
    } catch (err) {
      fail(err)
    } finally {
      setBusy('')
    }
  }

  async function save(next: PushPrefs) {
    setPrefs(next)
    if (!sub) return
    setBusy('save')
    try {
      await updatePush(sub, next)
    } catch (err) {
      fail(err)
    } finally {
      setBusy('')
    }
  }

  if (support === 'needs-install') {
    return (
      <div className="space-y-2 text-sm text-ink-2">
        <p>On iPhone, notifications work once WatchVault is on your Home Screen:</p>
        <ol className="list-decimal space-y-1 pl-5 text-ink-3">
          <li>
            Tap <Share className="inline size-4 align-text-bottom" /> Share in Safari, then <span className="text-ink-2">Add to Home Screen</span>.
          </li>
          <li>Open WatchVault from the Home Screen, unlock, and come back here.</li>
        </ol>
      </div>
    )
  }
  if (support === 'unsupported') return <p className="text-sm text-ink-3">This browser can't show web notifications.</p>
  if (blocked) {
    return <p className="text-sm text-ink-3">Notifications are blocked. On iPhone: Settings → Notifications → WatchVault → Allow Notifications. Then reopen the app.</p>
  }
  if (!checked) return <Loader2 className="size-4 animate-spin text-ink-3" />

  if (!sub) {
    return (
      <button className="btn-primary" disabled={!!busy} onClick={() => void turnOn()}>
        {busy === 'on' ? <Loader2 className="size-4 animate-spin" /> : <Bell className="size-4" />} Turn on notifications
      </button>
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="label mb-2">When an episode airs</div>
        <Segmented
          value={prefs.lead === null ? 'off' : String(prefs.lead)}
          onChange={(v) => void save({ ...prefs, lead: v === 'off' ? null : Number(v) })}
          options={LEAD_OPTIONS}
        />
        <p className="mt-1.5 text-xs text-ink-3">Shows that only have an air date, not a time, appear in the daily summary instead.</p>
      </div>
      <div>
        <div className="label mb-2">Daily summary of what airs today</div>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            value={prefs.digest ? 'on' : 'off'}
            onChange={(v) => void save({ ...prefs, digest: v === 'on' ? (prefs.digest ?? '09:00') : null })}
            options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]}
          />
          {prefs.digest && (
            <input
              type="time"
              className="input w-32"
              aria-label="Summary time"
              defaultValue={prefs.digest}
              onBlur={(e) => /^\d{2}:\d{2}$/.test(e.target.value) && e.target.value !== prefs.digest && void save({ ...prefs, digest: e.target.value })}
            />
          )}
        </div>
        <p className="mt-1.5 text-xs text-ink-3">At your local time ({prefs.tz.replace(/_/g, ' ')}). Skipped on days with nothing airing.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          className="btn-ghost"
          disabled={!!busy}
          onClick={async () => {
            setBusy('test')
            try {
              await api.pushTest(sub.endpoint)
              toast('Test sent — it should arrive in a few seconds', { tone: 'success' })
            } catch (err) {
              fail(err)
            } finally {
              setBusy('')
            }
          }}
        >
          {busy === 'test' ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send a test
        </button>
        <button
          className="btn-quiet"
          disabled={!!busy}
          onClick={async () => {
            setBusy('off')
            try {
              await disablePush(sub)
              setSub(null)
              toast('Notifications are off for this device')
            } catch (err) {
              fail(err)
            } finally {
              setBusy('')
            }
          }}
        >
          <BellOff className="size-4" /> Turn off
        </button>
      </div>
    </div>
  )
}

type Matched = ImportRow & { match: Candidate | null | 'pending'; include: boolean }

/** Paste or CSV → identify each title in the catalogue → review → import. */
function SmartImport() {
  const [mode, setMode] = useState<'paste' | 'csv'>('paste')
  const [text, setText] = useState('')
  const [rows, setRows] = useState<Matched[] | null>(null)
  const [status, setStatus] = useState<Status>('completed')
  const [busy, setBusy] = useState<string>('')
  const toast = useToast()
  const qc = useQueryClient()
  const sync = useSync()
  const { requestEdit } = useUnlock()
  const fileRef = useRef<HTMLInputElement>(null)

  async function identifyAll(input: ImportRow[]) {
    if (!requestEdit()) return
    if (!input.length) return toast('No titles found in that input', { tone: 'error' })
    if (input.length > 600) return toast('Import at most 600 titles at a time', { tone: 'error' })
    const out: Matched[] = input.map((r) => ({ ...r, match: 'pending', include: true }))
    setRows([...out])
    try {
      for (let i = 0; i < out.length; ) {
        setBusy(`Looking up ${Math.min(i + 1, out.length)}–${Math.min(i + 25, out.length)} of ${out.length}…`)
        const chunk = out.slice(i, i + 25)
        const { matches } = await api.identify(chunk.map((r) => ({ title: r.title, year: r.year, kind: r.kind })))
        // The server stops at its time limit; carry on from the first unanswered row.
        let done = 0
        while (done < chunk.length && matches[done] !== 'pending' && matches[done] !== undefined) {
          out[i + done].match = matches[done] as Candidate | null
          done++
        }
        if (!done) {
          out[i].match = null // one title that alone outruns the limit: keep it as typed
          done = 1
        }
        i += done
        setRows([...out])
      }
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Lookup failed', { tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  async function commit() {
    if (!rows) return
    const chosen = rows.filter((r) => r.include)
    const titles = chosen.map((r) => {
      const m = r.match && r.match !== 'pending' ? r.match : null
      return {
        ...(m ?? {}),
        title: m?.title ?? r.title,
        kind: m?.kind ?? r.kind ?? 'series',
        year: m?.year ?? r.year,
        status: r.status ?? status,
        rating: r.rating ?? 0,
        completedAt: (r.status ?? status) === 'completed' ? new Date().toISOString() : null,
      }
    })
    setBusy('Saving…')
    try {
      const res = await api.importData({ titles }, 'merge')
      await qc.invalidateQueries({ queryKey: keys.titles })
      toast(`Imported ${res.added}${res.skipped ? ` · ${res.skipped} already in your vault` : ''}`, { tone: 'success' })
      setRows(null)
      setText('')
      // Fetch seasons, episodes and artwork for everything new.
      void sync.run({ quiet: true })
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Import failed', { tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  if (rows) {
    const found = rows.filter((r) => r.match && r.match !== 'pending').length
    return (
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>
            Matched <b>{found}</b> of {rows.length}. Unmatched titles are added as typed.
          </span>
          <label className="flex items-center gap-2 text-xs text-ink-3">
            Default status
            <select className="input w-auto py-1.5 text-xs" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="max-h-96 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {rows.map((r, i) => {
            const m = r.match && r.match !== 'pending' ? r.match : null
            return (
              <label key={i} className={cn('flex cursor-pointer items-center gap-3 p-2.5', !r.include && 'opacity-40')}>
                <input type="checkbox" checked={r.include} onChange={() => setRows(rows.map((x, k) => (k === i ? { ...x, include: !x.include } : x)))} className="size-4 accent-[var(--color-accent)]" />
                {r.match === 'pending' ? (
                  <div className="skeleton aspect-[2/3] w-9 rounded-md" />
                ) : (
                  <Poster src={m?.poster} title={m?.title ?? r.title} size="w185" className="w-9 shrink-0" rounded="rounded-md" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{m?.title ?? r.title}</div>
                  <div className="truncate text-xs text-ink-3">
                    {m ? [m.year, KIND_LABEL[m.kind]].filter(Boolean).join(' · ') : r.match === 'pending' ? 'Looking up…' : 'No match — added as typed'}
                    {m && m.title.toLowerCase() !== r.title.toLowerCase() && <span> · from “{r.title}”</span>}
                  </div>
                </div>
                {r.status && <span className="text-xs text-ink-3">{STATUS_LABEL[r.status]}</span>}
              </label>
            )
          })}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-quiet" onClick={() => setRows(null)}>
            <X className="size-4" /> Cancel
          </button>
          <button className="btn-primary" disabled={Boolean(busy) || !rows.some((r) => r.include)} onClick={commit}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} {busy || `Import ${rows.filter((r) => r.include).length}`}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'paste', label: 'Paste a list' },
          { value: 'csv', label: 'CSV file' },
        ]}
      />
      {mode === 'paste' ? (
        <>
          <textarea
            className="input mt-3 font-mono text-xs"
            rows={7}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'One title per line, e.g.\nBreaking Bad\nSpirited Away (2001)\nFrieren'}
          />
          <div className="mt-3 flex justify-end">
            <button className="btn-primary" disabled={!text.trim() || Boolean(busy)} onClick={() => identifyAll(rowsFromList(text))}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <ListPlus className="size-4" />} {busy || 'Find these titles'}
            </button>
          </div>
        </>
      ) : (
        <div className="mt-3">
          <p className="mb-3 text-sm text-ink-3">Exports from MyAnimeList, Letterboxd, IMDb or Trakt work — title, year, type, status and rating columns are recognised.</p>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,text/csv"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) await identifyAll(rowsFromCSV(await f.text()))
            }}
          />
          <button className="btn-ghost" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)}>
            <FileSpreadsheet className="size-4" /> Choose CSV file
          </button>
        </div>
      )}
    </div>
  )
}

function BackupImport() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const qc = useQueryClient()
  const sync = useSync()
  const { requestEdit } = useUnlock()

  // v1 kept the library in this browser's localStorage.
  const legacy = useMemo(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('watchvault_library') ?? 'null')
      return Array.isArray(raw) && raw.length ? raw : null
    } catch {
      return null
    }
  }, [])

  async function run(data: unknown, m: 'merge' | 'replace') {
    if (!requestEdit()) return
    if (m === 'replace' && !confirm('Replace your whole vault with this backup? Titles not in the file will be deleted.')) return
    setBusy(true)
    try {
      const res = await api.importData(data, m)
      await qc.invalidateQueries({ queryKey: keys.titles })
      toast(`Imported ${res.added} titles${res.skipped ? `, skipped ${res.skipped} duplicates` : ''}`, { tone: 'success' })
      void sync.run({ quiet: true })
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'That file could not be imported', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              await run(JSON.parse(await f.text()), mode)
            } catch {
              toast('That is not a JSON backup', { tone: 'error' })
            }
          }}
        />
        <button className="btn-ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <FileJson className="size-4" />} Restore a backup (.json)
        </button>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'merge', label: 'Merge' },
            { value: 'replace', label: 'Replace all' },
          ]}
        />
      </div>
      <p className="text-xs text-ink-3">Backups from both the old and the new WatchVault work. Merge skips titles you already have.</p>
      {legacy && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line-strong p-3">
          <span className="flex items-center gap-2 text-sm">
            <History className="size-4 text-ink-3" /> This browser still holds <b>{legacy.length}</b> titles from the old app.
          </span>
          <button className="btn-ghost btn-sm" disabled={busy} onClick={() => run({ library: legacy }, 'merge')}>
            Merge them in
          </button>
        </div>
      )}
    </div>
  )
}

export default function Settings() {
  const [theme, setTheme] = useTheme()
  const session = useSession()
  const status = useSyncStatus()
  const sync = useSync()
  const { data: titles = [] } = useTitles()
  const { openUnlock } = useUnlock()
  const qc = useQueryClient()
  const toast = useToast()
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) setTimeout(() => document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' }), 100)
  }, [hash])
  const editor = session.data?.editor
  const missingArt = titles.filter((t: Title) => !t.poster).length

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 pt-6 md:px-8 lg:pt-10">
      <h1 className="font-display text-3xl font-medium md:text-4xl">Settings</h1>

      <Section icon={<KeyRound className="size-4" />} title="Editing" desc="Anyone with the link can browse. Editing needs your passcode, and stays unlocked on this device for 30 days.">
        {editor ? (
          <button
            className="btn-ghost"
            onClick={async () => {
              qc.setQueryData(keys.session, await api.logout())
              // Re-fetch as a visitor, so private notes leave this device's cache.
              void qc.invalidateQueries({ queryKey: keys.titles })
              toast('Locked on this device')
            }}
          >
            <Lock className="size-4" /> Lock this device
          </button>
        ) : session.data?.canLogin ? (
          <button className="btn-primary" onClick={openUnlock}>
            <KeyRound className="size-4" /> Unlock editing
          </button>
        ) : (
          <p className="text-sm text-ink-3">No passcode is configured, so this vault is read-only. Add an admin passcode in Netlify’s environment variables to enable editing.</p>
        )}
      </Section>

      <Section id="notifications" icon={<Bell className="size-4" />} title="Notifications" desc="Get a notification on this device when an episode you follow airs.">
        {editor ? <Notifications /> : <p className="text-sm text-ink-3">Unlock editing to turn on notifications.</p>}
      </Section>

      <Section icon={<RefreshCw className="size-4" />} title="Sync" desc="New seasons, episode counts, air dates and artwork are refreshed every hour on the server. You can also sync now.">
        <div className="flex flex-wrap items-center gap-4">
          <button className="btn-primary" disabled={!editor || sync.running} onClick={() => void sync.run()}>
            <RefreshCw className={cn('size-4', sync.running && 'animate-spin')} /> {sync.running ? `Syncing… ${sync.checked} done` : 'Sync now'}
          </button>
          <div className="text-sm text-ink-3">
            Last full sync {ago(status.data?.lastSync)}
            {status.data?.stale ? ` · ${status.data.stale} due` : ''}
            {missingArt ? ` · ${missingArt} without artwork` : ' · all artwork present'}
          </div>
        </div>
      </Section>

      <Section icon={<SunMoon className="size-4" />} title="Appearance">
        <Segmented
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'dark', label: <span className="flex items-center gap-1.5"><Moon className="size-3.5" /> Dark</span> },
            { value: 'light', label: <span className="flex items-center gap-1.5"><Sun className="size-3.5" /> Light</span> },
            { value: 'system', label: 'System' },
          ]}
        />
      </Section>

      <Section id="import" icon={<Upload className="size-4" />} title="Add many at once" desc="Paste titles or load a CSV. Each one is matched in the catalogue — artwork, type and episodes included — and you review before anything is saved.">
        <SmartImport />
      </Section>

      <Section icon={<History className="size-4" />} title="Backups">
        <BackupImport />
      </Section>

      <Section icon={<Download className="size-4" />} title="Export" desc={editor ? 'Your data, any time.' : 'Unlock editing to download your data.'}>
        {editor && (
        <div className="flex flex-wrap gap-3">
          <a className="btn-ghost" href={api.exportUrl} download>
            <FileJson className="size-4" /> JSON backup
          </a>
          <button className="btn-ghost" onClick={() => download(`watchvault-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(titles), 'text/csv')}>
            <FileSpreadsheet className="size-4" /> CSV spreadsheet
          </button>
        </div>
        )}
      </Section>

      <p className="pb-6 text-center text-xs text-ink-3">
        WatchVault 2 · metadata from TMDB, AniList and TVmaze. This product uses the TMDB API but is not endorsed or certified by TMDB.
      </p>
    </div>
  )
}
