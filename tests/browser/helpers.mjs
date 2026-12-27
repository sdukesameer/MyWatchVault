export const APP = 'http://127.0.0.1:5299'
export const BUILT = 'http://127.0.0.1:5298'
export const CARD = 'main a[href^="/title/"]'

export const failures = []
export function ok(name, passed, detail = '') {
  if (!passed) failures.push(`${name} ${detail}`.trim())
  console.log(passed ? '  ok  ' : '  FAIL', name, detail)
}

export const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/** Whether `test` becomes true in time. */
export async function until(test, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await test()) return true
  return Boolean(await test())
}
export const appears = (locator, ms) => until(async () => (await locator.count()) > 0, ms)

export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
export const DESKTOP = { viewport: { width: 1440, height: 900 } }

/** A page of its own, with `errors` collected. Only the local app answers; the catalogue and artwork don't. */
export async function open(browser, options = PHONE) {
  const context = await browser.newContext({ serviceWorkers: 'block', ...options })
  await context.route(
    (url) => url.hostname !== '127.0.0.1' || url.pathname.startsWith('/api/catalog/'),
    (route) => route.abort(),
  )
  const page = await context.newPage()
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(e.message))
  return page
}

/** Runs named checks side by side. One that throws fails, and the rest go on. */
export async function runAll(checks) {
  await Promise.all(Object.entries(checks).map(([name, check]) => check().catch((e) => ok(name, false, e.message.split('\n')[0]))))
}

export const scrollTo = async (page, y) => {
  await page.evaluate((to) => window.scrollTo(0, to), y)
  await wait(250)
}
export const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY))
