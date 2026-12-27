#!/usr/bin/env node
/**
 * npm run test:browser            every check
 * npm run test:browser flow       only the named ones: contrast, flow, behaviour, build, screens
 *
 * Runs the real app in the installed Chrome (or CHROME_CHANNEL=msedge). It uses a new, temporary database
 * with no keys, and blocks other hosts, so it can't reach the live vault or your own local data.
 * Screenshots go to a temporary folder, printed at the end.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { behaviour } from './behaviour.mjs'
import { build } from './build.mjs'
import { contrast } from './contrast.mjs'
import { few, one, worst } from './data.mjs'
import { flow } from './flow.mjs'
import { APP, BUILT, failures, ok, until } from './helpers.mjs'
import { screens } from './screens.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const all = ['contrast', 'flow', 'behaviour', 'build', 'screens']
const wanted = process.argv.slice(2)
const unknown = wanted.filter((w) => !all.includes(w))
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(', ')}. Choose from ${all.join(', ')}.`)
  process.exit(2)
}
const runs = (name) => !wanted.length || wanted.includes(name)

const work = mkdtempSync(join(tmpdir(), 'watchvault-data-'))
const shots = mkdtempSync(join(tmpdir(), 'watchvault-screens-'))

// Set even when empty: a value here wins over the same name in a local settings file.
const blank = ['TURSO_AUTH_TOKEN', 'ADMIN_PASSCODE', 'SESSION_SECRET', 'PUBLIC_READ', 'TMDB_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'COHERE_API_KEY']
const settings = { ...process.env, ...Object.fromEntries(blank.map((k) => [k, ''])), TURSO_DATABASE_URL: `file:${join(work, 'test.db').replaceAll('\\', '/')}` }

const started = []
function vite(...args) {
  const child = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), ...args], { cwd: root, env: settings, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  child.stdout.on('data', (d) => (log += d))
  child.stderr.on('data', (d) => (log += d))
  started.push(child)
  return { child, log: () => log, ended: new Promise((done) => child.on('exit', done)) }
}
async function serve(url, ...args) {
  const { hostname, port } = new URL(url)
  const answers = () => fetch(url).then(() => true, () => false)
  // Never use a server someone else started: its titles would be replaced.
  if (await answers()) throw new Error(`Port ${port} is in use. Close what runs there, then try again.`)
  const server = vite(...args, '--host', hostname, '--port', port, '--strictPort')
  // Its own word that it has the port, and not just any answer from there.
  const up = await until(() => server.log().includes('Local:') || server.child.exitCode !== null, 30_000)
  if (!up || server.child.exitCode !== null || !(await answers())) throw new Error(`Could not start ${url}\n${server.log()}`)
}

async function fill(titles) {
  const r = await fetch(`${APP}/api/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: APP },
    body: JSON.stringify({ mode: 'replace', data: { app: 'watchvault', version: 2, titles } }),
  })
  if (!r.ok) throw new Error(`Could not load the test titles: ${r.status} ${await r.text()}`)
}

let browser
try {
  if (runs('contrast')) contrast(join(root, 'src/index.css'))
  if (all.slice(1).some(runs)) {
    const outDir = join(work, 'dist')
    await serve(APP)
    const before = await (await fetch(`${APP}/api/titles`)).json()
    if (!Array.isArray(before) || before.length) throw new Error('Expected a new, empty database. Stopped before writing anything.')
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })

    if (runs('flow')) {
      await fill(few)
      await flow(browser)
    }
    if (['behaviour', 'build', 'screens'].some(runs)) await fill(worst)
    if (runs('behaviour')) await behaviour(browser)
    if (runs('build')) {
      // Not earlier: it would slow the computer during checks that depend on timing.
      const building = vite('build', '--outDir', outDir, '--emptyOutDir')
      if ((await building.ended) !== 0) throw new Error(`The build failed\n${building.log()}`)
      await serve(BUILT, 'preview', '--outDir', outDir)
      await build(browser)
    }
    if (runs('screens')) {
      console.log('\nScreens')
      await Promise.all([screens(browser, shots, 'worst', 'dark', [320, 390, 1440]), screens(browser, shots, 'worst', 'light', [390, 720])])
      await fill(one)
      await screens(browser, shots, 'one', 'dark', [390, 1440])
      await fill([])
      await screens(browser, shots, 'empty', 'dark', [390, 1440])
    }
  }
} catch (err) {
  ok('the checks ran to the end', false, err.message)
} finally {
  await browser?.close()
  await Promise.all(
    started.map((c) => c.exitCode !== null || c.signalCode !== null || new Promise((done) => (c.on('exit', done), c.kill()))),
  )
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
if (runs('screens')) console.log(`\nScreenshots: ${shots}`)
else rmSync(shots, { recursive: true, force: true })
console.log(failures.length ? `\n✖ ${failures.length} failed:\n  ${failures.join('\n  ')}` : '\n✔ all browser checks passed')
process.exit(failures.length ? 1 : 0)
