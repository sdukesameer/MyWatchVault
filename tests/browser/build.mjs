import { APP, BUILT, CARD, PHONE, appears, ok, open, runAll, until, wait } from './helpers.mjs'

const STATS = '**/assets/Stats-*.js'

/** Things the dev server can't show: separate screen files, and what the build does to the CSS. */
export async function build(browser) {
  console.log('\nProduction build')
  const visit = async () => {
    const p = await open(browser, PHONE)
    p.loads = 0
    p.on('domcontentloaded', () => p.loads++)
    // Only the dev server runs the API.
    await p.route(`${BUILT}/api/**`, async (route) => {
      const url = route.request().url()
      if (url.includes('/api/catalog/')) return route.abort()
      const r = await fetch(url.replace(BUILT, APP))
      await route.fulfill({ status: r.status, body: await r.text(), contentType: 'application/json' })
    })
    return p
  }
  const library = async (p) => {
    await p.goto(`${BUILT}/library`)
    await p.locator(CARD).first().waitFor()
    await wait(4500) // the other screens are fetched after 3 s
  }
  const stats = (p) => p.getByRole('heading', { name: 'Your stats' })
  const openStats = (p) => p.locator('header a[href="/stats"]').first().click()

  await runAll({
    'missing screen file': async () => {
      const p = await visit()
      await p.route(STATS, (route) => route.fulfill({ status: 404, body: '' }))
      await library(p)
      ok('a failed background download does not reload the page', p.loads === 1, `${p.loads} load`)
      await openStats(p)
      const sorry = p.getByText("This screen didn't load")
      ok('opening a missing screen reloads once, then explains', (await until(async () => p.loads === 2 && (await sorry.count()) === 1)), `${p.loads} loads`)
      ok('the menu stays', (await p.locator('nav a').count()) > 0)
      await p.unroute(STATS)
      await p.getByRole('button', { name: 'Reload' }).click()
      ok('Reload recovers', await appears(stats(p)))
    },
    'offline screens': async () => {
      const p = await visit()
      await library(p)
      await p.route('**/assets/**', (route) => route.abort())
      await openStats(p)
      ok('every screen opens offline after the first visit', await appears(stats(p)))
    },
    'menu blur': async () => {
      const p = await visit()
      await p.goto(`${BUILT}/`)
      await p.locator('.glass').first().waitFor()
      const blur = await p.evaluate(() => getComputedStyle(document.querySelector('.glass')).backdropFilter)
      ok('the menu bars blur what is behind them', blur.includes('blur'), blur)
    },
  })
}
