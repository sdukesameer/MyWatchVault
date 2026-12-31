# WatchVault

A personal tracker for anime, series and movies: what you've watched, where you are, and what to watch next. Installable as an app on phone and desktop.

Picking up development, by hand or with an AI assistant? Start with [HANDOFF.md](HANDOFF.md).

## What it does

- **Home** — a hero carousel of what you're part-way through, then rails for new episodes, ready-to-watch, airing this week, your watchlist and recently finished.
- **One-tap progress** — `+ EP` on any card marks the next episode watched, moves the status along (plan → watching → completed) and offers Undo.
- **Episode tracker** — per-season episode grids on each title page; tap an episode to mark it and everything before it.
- **Calendar** — real air dates for everything you follow, in your timezone, plus what's out now and unwatched.
- **Library** — search, filter by type, status, genre, rating and tags, sort, grid or list view, and bulk edit.
- **Discover** — AI picks built from your star ratings, plus trending and "similar to" rails.
- **Stats** — time watched (from real runtimes), episodes, completions per month, status and type breakdowns.
- **Add anything** — `Ctrl K` or `/` searches your vault and the catalogue together, and forgives typos. You can also paste a list or load a CSV from MyAnimeList, Letterboxd, IMDb or Trakt; each row is matched to the catalogue and shown for review before saving.
- **Backup** — export or import JSON, and export CSV. A v1 backup imports as-is.
- **Notifications** — an alert when an episode you follow airs (or 15 min / 1 h before), and an optional daily summary at a time you pick. On iPhone, add the app to the Home Screen first (iOS 16.4+), then turn them on in **Settings → Notifications**.
- **Light, dark or system theme**, keyboard friendly, and works offline once loaded.

## Why the artwork is reliable now

v1 never stored posters. The browser re-guessed them by title on every visit against keyless APIs, and a single failed lookup was remembered as "no artwork". v2 resolves each title **on the server by its exact ID** (TMDB, AniList, TVmaze) and **stores** the poster and backdrop with the title. The client shows the image at the size it is drawn, over a plain cover with its name, so a slow or missing image never leaves a broken box. Titles are refreshed every hour in the background.

## Architecture

| Layer | Stack |
|---|---|
| Client | Vite, React 19, TypeScript, Tailwind 4, TanStack Query, React Router, PWA service worker |
| API | Netlify Functions (TypeScript) under `/api/*`, plus an hourly scheduled sync |
| Data | Turso (libSQL): one row per title, plus `meta` and `rate_limits` tables |
| Catalogue | TMDB (key), AniList and TVmaze (keyless), Wikipedia for misspelled searches; responses memoised in the function |
| AI | Gemini, Groq, OpenRouter or Cohere, whichever keys are set, tried in order |

```
src/        React app (routes/, components/, lib/)
shared/     types and progress logic used by both client and functions (unit-tested)
netlify/
  functions/  auth, titles, transfer, catalog, sync, sync-scheduled, discover
  lib/        db, auth, catalogue clients, refresh, AI, rate limiting
public/     manifest, service worker, icons, security headers (_headers)
scripts/    build guards: menu blur, strict CSP, no server secrets in the bundle
tests/browser/  checks in a real browser: click-through, slow or lost connections, every screen with worst-case data
```

**Auth.** Anyone with the link can browse (set `PUBLIC_READ=false` to require the passcode for reading too). Editing needs the admin passcode, which issues a signed, HttpOnly session cookie that lasts 30 days. Login attempts are rate-limited per IP and globally.

**Notifications.** Web Push, sent by a scheduled function every 10 minutes. The VAPID keys are derived from `SESSION_SECRET` (or the passcode), so there is nothing extra to configure; changing `SESSION_SECRET` means turning notifications on again on each device. Shows that only have an air date, not a time, go in the daily summary rather than a timed alert.

**Sync.** Seasons store `watched`, `total` and `aired`, so "new episodes" means aired and unwatched, and is flagged only when a sync actually finds more. The hourly job refreshes titles older than 20 hours, and opening the app triggers a quiet catch-up if the last sync was more than 6 hours ago. The Sync button checks every title except dropped ones, and shows how many are done.

## Environment variables (Netlify)

These are the same variables v1 used, so an existing site needs no changes.

| Variable | |
|---|---|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | database |
| `ADMIN_PASSCODE` | enables editing |
| `TMDB_API_KEY` | movie and series metadata and artwork (strongly recommended) |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `COHERE_API_KEY` | any one enables AI picks |
| `SESSION_SECRET` | optional; derived from the passcode when unset |
| `PUBLIC_READ` | optional; `false` makes reading need the passcode too |
| `AI_PROVIDER_ORDER` | optional, for example `groq,gemini` |

## Moving from v1

Nothing to do. The first request after deploy copies the v1 vault into the new `titles` table, and leaves the old row untouched as a fallback. The hourly sync then fills in artwork and episode data; **Settings → Sync now** does it immediately. Data still sitting in a browser's local storage from v1 can be merged from **Settings → Import**.

## Local development

```bash
npm install
cp .env.example .env   # all optional locally
npm run dev            # app and /api functions on http://localhost:5173
```

With no `TURSO_DATABASE_URL`, a local SQLite file in `.data/` is used. With no passcode set, editing is open, locally only.

```bash
npm test               # unit tests (vitest)
npm run typecheck
npm run build          # tests + typecheck + build + CSS, CSP and bundle-secret checks
npm run test:browser   # the app in Chrome, on a temporary database (about a minute)
```

On Windows, run these from PowerShell rather than Git Bash: a lower-case drive letter in Git Bash makes vitest load React twice.
