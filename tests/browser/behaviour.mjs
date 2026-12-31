import { APP, CARD, PHONE, appears, ok, open, runAll, scrollTo, scrollY, until, wait } from './helpers.mjs'

const near = (a, b) => Math.abs(a - b) < 5
const library = async (p) => {
  await p.goto(`${APP}/library`)
  await p.locator(CARD).first().waitFor()
}
const stats = async (p) => {
  await p.goto(`${APP}/stats`)
  await p.getByRole('heading', { name: 'Your stats' }).waitFor()
}
const refuse = (route) => route.fulfill({ status: 401, json: { error: 'unauthorized' } })

/** What has broken before, with 1,017 titles: slow answers, lost connections, Back, refresh and dialogs. */
export async function behaviour(browser) {
  console.log('\nBehaviour')

  // Timing matters here, so nothing else runs beside it.
  await runAll({
    'fast taps': async () => {
      const p = await open(browser)
      let sent = 0
      await p.route('**/api/titles/*', async (route) => {
        if (route.request().method() !== 'PATCH') return route.continue()
        sent++
        await wait(700)
        await route.continue()
      })
      await p.goto(`${APP}/title/w-word`)
      const next = p.getByRole('button', { name: /^Watched Episode/ })
      await next.waitFor()
      const episode = async () => Number((await next.textContent()).match(/\d+/)[0])
      const start = await episode()
      const seen = []
      for (let i = 0; i < 3; i++) {
        await next.click()
        await wait(120)
      }
      for (let i = 0; i < 14; i++) {
        seen.push(await episode())
        await wait(250)
      }
      ok('three fast taps count three and never step back', sent === 3 && seen.every((n) => n === start + 3), `${start} to ${[...new Set(seen)]}, ${sent} requests`)
      // Asked of the server: the page would show its own copy.
      const saved = (await (await fetch(`${APP}/api/titles`)).json()).find((t) => t.id === 'w-word').seasons[0].watched
      ok('and are saved', saved === start + 2, `${saved} watched`)
    },
  })

  await runAll({
    'back and refresh': async () => {
      const p = await open(browser)
      await library(p)
      await scrollTo(p, 6000)
      const left = await scrollY(p)
      await p.evaluate((card) => [...document.querySelectorAll(card)].find((a) => a.getBoundingClientRect().top > 300).click(), CARD)
      await p.waitForURL(/\/title\//)
      await wait(300)
      ok('a title opens at the top', (await scrollY(p)) === 0)
      const name = await p.title()
      ok('the tab carries its name', name.endsWith(' · WatchVault'), name)
      await p.goBack()
      ok('Back returns to the same place', left > 1000 && (await until(async () => near(await scrollY(p), left))), `${left} to ${await scrollY(p)}`)
      ok('no page errors on the way', !p.errors.length, p.errors.join(' | '))
    },
    'refresh deep in the library': async () => {
      const p = await open(browser)
      await library(p)
      await until(async () => {
        await scrollTo(p, 1e7)
        return (await scrollY(p)) > 21_000
      })
      await scrollTo(p, 20_000)
      const left = await scrollY(p)
      await p.reload()
      ok('refresh keeps the place past the first 120 titles', left > 15_000 && (await until(async () => near(await scrollY(p), left))), `${left} to ${await scrollY(p)}`)
    },
    'refresh on a screen loaded on demand': async () => {
      const p = await open(browser)
      await stats(p)
      await scrollTo(p, 900)
      await p.reload()
      ok('refresh keeps the place on Stats', await until(async () => near(await scrollY(p), 900)), await scrollY(p))
      await scrollTo(p, 300)
      await wait(1500)
      ok('and never pulls the reader back', (await scrollY(p)) === 300, await scrollY(p))
    },
    'a new visit': async () => {
      const p = await open(browser)
      await library(p)
      await scrollTo(p, 2000)
      await p.goto(`${APP}/title/w-long`)
      await wait(1200)
      ok('a title opened from a notification starts at the top', (await scrollY(p)) === 0, await scrollY(p))
    },
    'sync count': async () => {
      const p = await open(browser, { ...PHONE, viewport: { width: 320, height: 700 } })
      const asked = []
      await p.route('**/api/sync', async (route) => {
        if (route.request().method() !== 'POST') return route.continue()
        asked.push(route.request().postDataJSON())
        await wait(500)
        const left = [500, 300, 0][asked.length - 1] ?? 0
        await route.fulfill({ json: { checked: 200, updated: 200, failed: 0, newContent: [], remaining: left, before: 'run-1' } })
      })
      await p.goto(`${APP}/settings`)
      const sync = p.getByRole('button', { name: 'Sync now', exact: true })
      await sync.click()
      const header = p.locator('header')
      ok('sync counts up in steps', (await appears(header.getByText('200/700'))) && (await appears(header.getByText('400/700'))))
      const extra = await p.evaluate(() => document.querySelector('header').scrollWidth - document.documentElement.clientWidth)
      if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT })
      ok('and the count fits a 320px header', extra <= 0, `${extra}px over`)
      ok('and ends with the total', await appears(p.getByText('700 checked. Everything is up to date')))
      ok('every step belongs to one run over all titles', asked.length === 3 && asked.every((a) => a.all) && asked[2].before === 'run-1')
    },
    'sync cut off': async () => {
      const p = await open(browser)
      const asked = []
      let down = false
      await p.route('**/api/sync', async (route) => {
        if (route.request().method() !== 'POST') return route.continue()
        const body = route.request().postDataJSON()
        if (body.ids) return route.fulfill({ json: { checked: 1, updated: 1, failed: 0, newContent: [], remaining: 0 } })
        if (down) return route.abort()
        asked.push(body)
        down = asked.length === 1
        // The second run: 25 fail and are skipped past, then the rest are done.
        const [updated, failed, remaining] = [[100, 0, 200], [0, 25, 200], [175, 0, 25]][asked.length - 1]
        await route.fulfill({ json: { checked: updated, updated, failed, newContent: [], remaining, before: 'run-1' } })
      })
      await p.goto(`${APP}/settings`)
      const sync = p.getByRole('button', { name: 'Sync now', exact: true })
      await sync.click()
      ok('a sync that loses its connection says where it stopped', await appears(p.getByText('Stopped at 100/300'), 9000))
      down = false
      await sync.click()
      ok('and carries on from there, past titles that fail', await appears(p.getByText("275 checked. 25 couldn't be checked")))
      ok('without starting over', asked[1]?.before === 'run-1' && asked[2]?.skip === 25, JSON.stringify(asked))
    },
    'server down': async () => {
      const p = await open(browser)
      await p.route('**/api/titles', (route) => route.abort())
      await p.goto(`${APP}/library`)
      ok('a server that is down is not an empty vault', await appears(p.getByText("Couldn't load your vault"), 12_000))
      await p.unroute('**/api/titles')
      await p.getByRole('button', { name: 'Try again' }).click()
      ok('Try again recovers', await appears(p.locator(CARD)))
    },
    'private vault': async () => {
      const p = await open(browser)
      await library(p)
      const kept = () => p.evaluate(() => Boolean(localStorage.getItem('wv2_titles')))
      ok('the vault is kept for offline use', await until(kept))
      await p.route('**/api/titles', refuse)
      await p.reload()
      ok('a private vault offers Unlock', await appears(p.locator('main').getByRole('button', { name: 'Unlock' })))
      ok('and shows no older copy', (await p.locator(CARD).count()) === 0 && !(await kept()))
      await p.goto(`${APP}/settings`)
      ok('Settings still opens', await appears(p.getByRole('heading', { name: 'Settings' })))
    },
    'shared link': async () => {
      const p = await open(browser)
      await p.goto(`${APP}/preview?kind=series&title=One+Piece`)
      const back = p.locator('main').getByRole('button', { name: 'Library' })
      ok('a shared link offers the library, not a dead Back', await appears(back))
      await back.click()
      ok('and it works', await until(() => p.url().endsWith('/library')))
    },
    'search dialog': async () => {
      const p = await open(browser, { viewport: { width: 1280, height: 800 } })
      await library(p)
      await p.keyboard.press('Control+k')
      const dialog = p.getByRole('dialog', { name: 'Search' })
      ok('search opens from the keyboard', await appears(dialog))
      await p.keyboard.type('one piece')
      await wait(700)
      let inside = true
      for (let i = 0; i < 25; i++) {
        await p.keyboard.press('Tab')
        inside &&= await p.evaluate(() => Boolean(document.activeElement.closest('[role=dialog]')))
      }
      ok('Tab stays inside it', inside)
      await p.keyboard.press('Escape')
      ok('Escape closes it', await until(async () => (await dialog.count()) === 0))
    },
    'a better catalogue match': async () => {
      const p = await open(browser)
      await p.route('**/api/catalog/search*', (route) =>
        route.fulfill({ json: [{ title: 'One Piste', kind: 'movie', year: 2020, genres: [], overview: '', poster: null, backdrop: null, score: 7, tmdbId: 9, tmdbType: 'movie', tvmazeId: null, anilistId: null, malId: null, source: 'tmdb' }] }),
      )
      await library(p)
      await p.keyboard.press('Control+k')
      await p.keyboard.type('one piste')
      const dialog = p.getByRole('dialog', { name: 'Search' })
      await dialog.getByText('Closest in your vault').waitFor()
      await dialog.getByText('One Piste', { exact: true }).first().waitFor()
      await wait(400)
      const order = await dialog.locator('[data-row]').evaluateAll((rows) => rows.map((r) => `${r.dataset.row} ${r.textContent}`))
      ok('a right name in the catalogue comes before a guess from the vault', order[0].startsWith('0 ') && order[0].includes('One Piste') && order[1].includes('One Piece'), order[0])
      await p.keyboard.press('Enter')
      ok('and Enter opens it', await until(() => p.url().includes('/preview?') && p.url().includes('Piste')))
    },
    'long season': async () => {
      const p = await open(browser)
      await p.goto(`${APP}/title/w-op`)
      const range = p.getByLabel('Episode range')
      await range.waitFor()
      const chosen = await range.locator('option:checked').textContent()
      ok('a long season opens at the next episode', chosen.includes('1001'), chosen.trim())
      await range.selectOption('0')
      ok('and other ranges open', await appears(p.getByRole('button', { name: 'Episode 1', exact: true })))
    },
    'sort on a phone': async () => {
      const p = await open(browser)
      await library(p)
      await p.getByRole('button', { name: /Filters/ }).click()
      const sort = p.locator('select[aria-label=Sort]:visible')
      ok('the phone filters hold one sort control', (await until(async () => (await sort.count()) === 1)))
      await sort.selectOption('title')
      ok('and it sorts', await until(() => p.url().includes('sort=title')))
    },
  })
}
