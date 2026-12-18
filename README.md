# WatchVault

A polished, personal entertainment tracker with AI-powered sync and personalized recommendations. Track your anime, series, and movies, and let AI tell you when new seasons or sequels drop.

## Features
- **Rotating Continue Watching**: The hero cycles through everything you're part-way through every 5 seconds, with dots to jump straight to one. Pauses on hover/focus and respects `prefers-reduced-motion`.
- **One-Tap Progress**: A `+1 EP` button on every card advances the next unwatched season, auto-completes the title when you finish it, and offers an instant Undo.
- **Airing Calendar**: "What's New & Upcoming" shows real air dates — *One Piece · Sunday 19:46 · EP 1176* — pulled from AniList and TVmaze, no API key needed.
- **Installable (PWA)**: Add it to your phone's home screen; the app shell works offline. Code is served network-first, so a new deploy lands on the very next load rather than the one after.
- **Media Library**: Track anime, series, and movies with customizable tagging and watch status.
- **Personal Ratings**: Rate anything 1–5 stars. Ratings drive the sort, the rating filter, your average-rating stat, and the AI's taste profile. Click a star again to clear it.
- **Season Tracking**: Granular tracking for watched episodes vs total episodes per season.
- **Smart Deep Sync**: Checks AniList (with Jikan/Kitsu as fallbacks), TVmaze and TMDB for new seasons, episodes, air dates and runtimes, flagging anything with new content.
- **Auto-Metadata Population**: Manually adding an item by title instantly fetches the official poster, global rating, and synopsis in the background.
- **AI Recommendations**: Get personalized recommendations based on what you have liked and completed.
- **Bulk Import**: Paste a plain list of titles, one per line, and every detail — type, year, genre, poster, episode counts — is looked up automatically. Or load a CSV from MyAnimeList, Trakt, IMDb or Letterboxd and map the columns. CSV export too.
- **Bulk Editing**: Select one, many, or all visible titles and change status or remove in one go.
- **Grouping & Filtering**: Group your vault by status, type, genre or rating; filter by any of those plus a free-text search over titles, tags and genres.
- **Light & Dark Mode**: Toggle in the navbar; your choice is remembered.
- **Free Metadata Fallbacks**: AniList, Kitsu, iTunes and Wikipedia fill in artwork, runtimes and air dates with no API key required, so the app keeps working when MyAnimeList is down.
- **Batched Artwork**: Missing posters are fetched in bulk — AniList's GraphQL resolves 25 titles per request, so a 20-title backfill costs **one** API call instead of 20–60. Everything else runs 6-way concurrent, and results are cached for 30 days.
- **Self-healing Artwork**: A lookup that fails because a source is *down* is never recorded as "this title has no artwork" — only a source that actually answered can say that. Anything still missing is retried after 7 days, and **Settings ⚙️ → Missing artwork → Fetch now** re-checks the whole vault immediately (it works on a read-only device too, since posters are never stored in the cloud).
- **Optional Cloud Sync**: Share a read-only vault via Turso, gated behind an admin passcode for edits.
- **Privacy-first / API Key Security**: No API keys are stored in localStorage or exposed to the frontend in production.

## Tests

```bash
npm install       # once: playwright-core + serve
npm test          # starts a server on a free port, runs the end-to-end suite
npm test -- --only "season"    # run matching suites only
npm test -- --headed          # watch it run in a real window
npm test -- --live            # allow real API calls instead of stubs
```

The suite drives real Chrome and covers rendering and sort order, one-tap progress,
season-number identity, the completion cascade, the unsaved-changes guard, keyboard
shortcuts, filters/grouping/search, bulk actions, the airing schedule, runtime-based
stats, read-only enforcement, the passcode prompt, corrupted-storage recovery, PWA
installability (including that a deploy is served ahead of the cached copy while offline
still falls back to it), artwork retry after an upstream outage, and responsive layout at
three viewports. Metadata APIs are stubbed by
default so runs are deterministic. Set `CHROME_PATH` if Chrome isn't in a standard place.

## Quick Start (Local Development)

1. **Clone the repository**
2. **Create the environment file**
   Create a file at `js/env.js` and paste the following, replacing with your keys:
   ```javascript
   export const ENV_KEYS = {
     geminiKey: "YOUR_GEMINI_KEY",
     groqKey: "YOUR_GROQ_KEY",
     openrouterKey: "",
     cohereKey: "",
     unsplashKey: "YOUR_UNSPLASH_KEY"
   };
   ```
3. **Run a local server**
   ```bash
   npx serve . -p 3000
   ```
   Open `http://localhost:3000` in your browser.

## Deploying to Netlify

WatchVault is built to deploy seamlessly on Netlify with serverless functions for API key security.

1. Connect your GitHub repository to Netlify.
2. Set the following **Environment Variables** in the Netlify Dashboard:
   - `GEMINI_API_KEY` (Required for best results)
   - `GROQ_API_KEY` (Recommended fallback)
   - `OPENROUTER_API_KEY` (Optional fallback)
   - `COHERE_API_KEY` (Optional fallback)
   - `TMDB_API_KEY` (Optional, for season breakdowns and movie data)
   - `UNSPLASH_ACCESS_KEY` (Optional, for higher-quality posters)
   - `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_PASSCODE` (Optional, see Cloud Sync below)
3. Build Settings:
   - Build command: `npm run build-env` or `node build-env.js`
   - Publish directory: `.` (root directory)

## Cloud Sync (Turso) — optional

By default WatchVault stores everything in your browser's `localStorage`. Point it at a
[Turso](https://turso.tech) database and the vault becomes shareable: anyone can **read** it,
but only someone with the admin passcode can **edit**.

1. Create a database and token:
   ```bash
   turso db create watchvault
   turso db show watchvault --url      # → TURSO_DATABASE_URL
   turso db tokens create watchvault   # → TURSO_AUTH_TOKEN
   ```
2. Add `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` and `ADMIN_PASSCODE` to your Netlify
   environment variables. The table is created automatically on first use.
3. Open **Settings ⚙️ → Cloud Sync** and enter the passcode to unlock editing. The passcode
   is exchanged for a signed editor session that expires after 12 hours and lives in
   `sessionStorage`, so closing the tab locks it again. The passcode itself is never stored.
   Use a long random passcode: login attempts are rate-limited, and changing
   `ADMIN_PASSCODE` signs every session out.

Only text is stored — titles, statuses, seasons, ratings, tags and notes. Poster images are
never written to the database; they're re-fetched locally from the free artwork sources, so
rows stay small. If these variables aren't set, the cloud UI stays hidden and the app works
exactly as before, fully local and fully editable.

## Architecture & Security

This project uses a **Server-Side API Proxy** pattern.
- In **production (Netlify)**, frontend requests go to `/.netlify/functions/ai-proxy`. The Netlify serverless function securely reads environment variables and makes the actual calls to Gemini, Groq, OpenRouter, and Cohere.
- The AI proxy implements a **cascade fallback**: it tries Gemini Flash first, then Gemini Flash Lite, then Groq 70B, Groq 8B, OpenRouter, and finally Cohere Command R.
- In **local development only**, the app falls back to direct API calls using the keys you put in `js/env.js`. That file is gitignored.
- Every function only answers this site's own origins, is rate-limited per IP, and caps request sizes. The TMDB proxy only allows the six lookups the app makes, with numeric ids, so it can't be used as a general TMDB proxy on your key. Security headers (CSP without inline script, `X-Frame-Options`, `nosniff`, …) are set in `netlify.toml`.
- `build-env.js` deliberately writes an **empty** `js/env.js` during the Netlify build. `js/env.js` is served to the browser, so any key written there would be readable by every visitor. Real keys stay in the Netlify environment and are only read server-side by the proxy functions. The browser never falls back to direct keyed calls in production.

## Getting the AI working

The app tries several providers in order and uses the first that answers. If you see
"AI unavailable", check the Netlify **function logs** — the proxy names the exact failure
for each provider.

Common causes:
- **Gemini 403** — the key is invalid, restricted, or belongs to a project without the
  *Generative Language API* enabled. Create a fresh key at
  [aistudio.google.com/apikey](https://aistudio.google.com/apikey), choose a project, and
  leave the key unrestricted while testing. Paste it into `GEMINI_API_KEY` and redeploy
  (env-var changes need a redeploy to reach the functions).
- **Groq 429** — free-tier rate limit. It clears on its own after a minute.
- **404 from a provider** — that model was retired. Model IDs move around on free tiers.

To try a different provider first, set `AI_PROVIDER_ORDER` in Netlify, e.g.:

```
AI_PROVIDER_ORDER = groq,gemini,cohere,openrouter
```

Providers with no key configured are skipped instantly rather than timing out, so you can
run with a single key. Groq is usually the fastest free option; Gemini has the most
generous free quota.

## Free API Keys
You can run this project completely for free by getting keys here:
- [Google Gemini API](https://aistudio.google.com/apikey)
- [Groq API](https://console.groq.com/keys)
- [OpenRouter API](https://openrouter.ai/keys)
- [Cohere API](https://dashboard.cohere.com/api-keys)
- [Unsplash API](https://unsplash.com/developers)
