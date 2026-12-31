# WatchVault: handoff

For an AI assistant or developer picking this project up on any computer. Last updated 2026-12-28. **Everything planned is built and live.** Read this file, then the [README](README.md) for features, architecture and environment variables.

This repository is public. Never put secrets, private details or notes about security weaknesses in this file, a commit, a pull request or an issue.

## Where things stand

| | |
|---|---|
| **Live** | https://mywatchvault.netlify.app, app code as on `main`. Every push to `main` deploys it |
| **Code** | `sdukesameer/MyWatchVault`, branch `main`. No open work on other branches |
| **Data** | Turso, reached only by the Netlify Functions. About 440 titles |
| **Checks** | Lint and types clean, 120 tests pass, no known vulnerabilities in the packages the app ships |

**Not checked yet**

- On a real phone: that a notification arrives and opens the right title, and that the Home Screen icon looks right in dark mode. An iPhone keeps the old icon until the app is removed and added again; notifications may then need turning on again.
- Editing on the live site since the last release. It was tested on a local copy, because it would change real data.

**Still to do:** nothing is promised. Discover has no AI picks on the live site until the owner presses the button there.

## Start on a new computer

```bash
git clone https://github.com/sdukesameer/MyWatchVault.git
cd MyWatchVault
npm ci
npm run dev      # http://localhost:5173, app and API together
```

- Netlify builds with Node 22; Node 24 also works.
- No settings are needed. Without `TURSO_DATABASE_URL` it uses a local SQLite file in `.data/`, and without `ADMIN_PASSCODE` editing is open, locally only. Keep it that way for development, so nothing touches the live data.
- Without `TMDB_API_KEY`, movies and most series have no artwork. To add keys, see `.env.example`.
- The live settings are in Netlify, under environment variables. They are not in the repository, and an assistant should not read or print them.
- On Windows, use PowerShell, not Git Bash.

## Rules that must not be broken

1. **Keep `@libsql/client`.** Don't move to the `@tursodatabase` packages unless the owner asks.
2. **Ask before any write to the live database.** The old `vault` row from version 1 stays as a fallback.
3. **Commit, push and deploy only when the owner asks.**
4. **Never read, print or commit `.env` files, tokens or the passcode.** Server settings are read only in `netlify/lib/env.ts`, never from `src/`.
5. **Keep the content security policy strict** (`public/_headers`). No inline scripts and no calls from the browser to other hosts; go through a function.
6. **Every write checks the passcode on the server** (`requireEditor`), and every read of the vault goes through `requireReader`. Hiding a button is not enough.
7. **ESLint stays at zero.** Fix the cause. Disable a rule only with a reason on that line.
8. **A bug fix gets a test that fails without it.**

## Decisions, and why

### Look

- Neutral graphite with one amber accent (`#e0a33e` dark, `#ba7a1a` light). It replaced a purple gradient look. Amber means the owner's own mark, such as progress and ratings, or the main action, so "On hold" is grey.
- Colours are tokens at the top of `src/index.css`. The background is repeated in `index.html`, `src/lib/theme.ts` and the manifest: change them together.
- Inter for text, Outfit for headings, normally weight 500, nothing under 11 px. No gradients on buttons, no glow, no emoji.
- The signature detail is the episode strip, one tick per episode. It shows up to 40 ticks in the Home hero and 24 on cards and rows. Longer shows, or an unknown count, get a plain bar. Unwatched ticks are half height, so colour is not the only difference.
- The app icon is an amber play mark on a dark tile. With a light tile, iPhone's dark mode showed it as black. Android's notification badge needs its own one-colour transparent image (`badge-96.png`).

### Data and matching

- One row per title, with the whole title as JSON in `data`. A new field needs no migration, but add it to `toTitle` in `shared/normalize.ts`, or it is dropped.
- **`sameWork` in `shared/progress.ts` is the only rule for "already in the vault".** The cards, adding, re-matching and backup merging all use it, partly through `workIndex`. A second rule makes the Add button offer what the server refuses. Catalogue ids decide first; then name, film or series, and years at most one apart.
- Tags drop spaces ("must watch" is stored as `mustwatch`). Changing that would split tags already in use.
- Search forgives typos (`shared/fuzzy.ts`). The vault and the library show the closest names only when nothing matches exactly. For the catalogue, `searchLoosely` asks Wikipedia's search for the likely name when nothing solid is found, because TMDB and AniList need the right letters. Imports and syncs use the strict `search`: a guess there would link the wrong title.
- Artwork is found once on the server, by exact id, and stored.

### Editing and loading (`src/lib/queries.ts`)

- An edit shows at once and is sent one at a time. While more edits of the same title wait, an answer is not shown, because it would undo the later taps.
- A write stops a refresh that is under way, and the refresh runs again after the last write.
- Edits made offline fail and roll back. They are never queued, because they would look saved and could be lost.
- The last vault is kept in local storage, so the app opens at once and offline. It is removed on locking, or when the server asks for the passcode.
- Always read titles through `useTitles`, and put vault screens inside `NeedsVault` in `src/App.tsx`. Otherwise a failed load looks like an empty vault.

### Screens and moving around

- `src/lib/scroll.ts` restores the scroll position, not the browser. Don't add `content-visibility` to the library grid: guessed heights sent Back to the wrong row, and it did not make scrolling smoother.
- Less-visited screens load on demand and are fetched in the background after 3 seconds. If a file is gone after a deploy, the app reloads once, then shows an error with a Reload button (`src/lib/preload.ts`, `ErrorBoundary.tsx`).
- `cn` only joins class names. It does not settle conflicts, so `hidden` together with `inline-flex` is unreliable.
- In CSS, write `-webkit-backdrop-filter` before `backdrop-filter`. The build keeps only the last one, and Chrome needs the standard one. `scripts/check-css.mjs` guards this. The dev server does not show the fault, so look at a production build too.

### Hosting

- `netlify.toml` answers 404 for a missing file under `/assets`. Without that, the page fallback answered with HTML that was then cached for a year. Keep it above the fallback.
- Raise `VERSION` in `public/sw.js` when the icon, manifest or caching rules change, or old copies can stay.
- The sync works in small batches, because a request has about 10 seconds. It runs every hour and refreshes titles older than 20 hours, never dropped ones. The Sync button checks every title, due or not, and shows the count; before that it often said "0 checked". Quiet runs, such as after an import, still take only what is due. Alerts go out every 10 minutes.
- Changing `SESSION_SECRET`, or the passcode when there is no secret, signs everyone out and means turning notifications on again on each device.

## Before a commit

```bash
npm run lint
npm run typecheck
npm run build     # also runs the tests, and the CSS, CSP and secret checks
```

For a change people can see, or one to loading, editing or moving around, also run:

```bash
npm run test:browser            # everything, about a minute
npm run test:browser flow       # or only: contrast, flow, behaviour, build, screens
```

- It needs Google Chrome installed. For Edge, set `CHROME_CHANNEL=msedge`.
- It starts its own servers on ports 5298 and 5299, with a new temporary database and no keys, and blocks other hosts. It can't reach the live vault or your local data.
- It covers a click-through, fast taps on a slow server, the sync count, Back and refresh, a server that is down, a private vault, a missing screen file, and every screen from 320 to 1440 px with worst-case data, one title and none. The titles are in `tests/browser/data.mjs`.
- It finds errors, overflow and tiny buttons, not ugliness. Look at the screenshots too; the folder is printed at the end.
- It does not run on GitHub or Netlify. Real artwork, notifications and real phones are not covered.

## Release

1. Push to `main` with an account that can write to the repository. Netlify then builds and deploys.
2. When it is ready, open the site on a phone-sized screen and check Home, Library and one title. Check that the browser console has no errors.
3. Check that the "Secret scan" and CodeQL runs on GitHub passed.
4. To undo a bad release, publish the previous deploy in Netlify, then revert the commit.

A "blocked inline script" message in the console comes from Netlify's own badge, not the app.

## Keeping this file useful

Update it in the same commit as the change it describes: the live commit and test count, a new decision with its reason, and anything not checked. Remove what is no longer true.
