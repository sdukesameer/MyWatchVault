import { APP, CARD, DESKTOP, ok, open, until, wait } from './helpers.mjs'

/** One person using the app on a computer, from marking an episode to searching. */
export async function flow(browser) {
  console.log('\nClick-through')
  const p = await open(browser, DESKTOP)
  const button = (name, exact) => p.getByRole('button', { name, exact })
  const strip = p.locator('main [role=progressbar]').first()
  const label = () => strip.getAttribute('aria-label')
  const reads = (start) => until(async () => (await label())?.startsWith(start))

  await p.goto(`${APP}/title/x-part`)
  await button(/^Watched/).waitFor()
  ok('the strip counts episodes', (await label()) === '10 of 18 episodes watched', await label())
  const ticks = await strip.locator('span').evaluateAll((all) => all.map((x) => (/h-full/.test(x.className) ? 'w' : /bg-tick/.test(x.className) ? 'a' : 'u')).join(''))
  ok('ticks show watched, aired and not aired', ticks === 'wwwwwwwwwwaaauuuuu', ticks)
  await button(/^Watched/).click()
  ok('mark the next episode', await reads('11 '))
  await button('Undo').click()
  ok('undo', await reads('10 '))
  await p.getByTitle('Mark up to episode 4 watched').click()
  ok('tap an episode', await reads('12 '))
  const stars = p.getByRole('radio', { name: '4 stars' })
  await stars.click()
  ok('rate', await until(async () => (await stars.getAttribute('aria-checked')) === 'true'))
  await button('Watching').first().click()
  await button('On hold').click()
  ok('change the status', await until(async () => (await button('On hold').count()) === 1 && (await button('Watching').count()) === 0))

  for (const [id, name] of [['x-long', 'a long show'], ['x-unknown', 'an unknown count']]) {
    await p.goto(`${APP}/title/${id}`)
    await strip.waitFor()
    ok(`${name} gets a plain bar`, (await strip.locator('span').count()) === 0, await label())
  }

  await p.goto(`${APP}/library`)
  await p.locator(CARD).first().waitFor()
  const filter = p.getByPlaceholder(/^Filter/)
  await filter.fill('part aired')
  ok('filter the library', await until(async () => (await p.locator(CARD).count()) === 1))
  await filter.fill('')
  await button('Select').click()
  const cards = p.locator('main .grid button[aria-pressed]')
  await cards.nth(0).click()
  await cards.nth(1).click()
  ok('select several', await until(async () => (await p.getByText('2 selected').count()) === 1))

  await p.keyboard.press('Control+k')
  await p.getByRole('dialog', { name: 'Search' }).waitFor()
  await p.keyboard.type('sever')
  ok('search from the keyboard', await until(async () => (await p.getByText('In your vault').count()) === 1))
  await p.goto(`${APP}/`)
  const search = button('Search or add').first()
  await search.waitFor()
  await wait(300)
  const { height } = await search.boundingBox()
  ok('the sidebar search stays on one line', height <= 40, `${height}px`)
  ok('no page errors in the click-through', !p.errors.length, p.errors.join(' | '))
}
