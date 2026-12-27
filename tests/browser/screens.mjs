import { join } from 'node:path'
import { APP, ok, open, wait } from './helpers.mjs'

const ROUTES = {
  worst: ['/', '/library', '/library?view=list', '/calendar', '/calendar?view=ready', '/stats', '/title/w-long', '/title/w-word', '/title/w-e', '/title/w-op', '/settings', '/discover'],
  one: ['/', '/library', '/stats', '/calendar', '/title/o1'],
  empty: ['/', '/library', '/stats', '/calendar', '/discover'],
}

/** Runs in the page: what sticks out sideways, and on phones what is too small to tap. */
function measure(phone) {
  const width = document.documentElement.clientWidth
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)
  const found = new Set()
  const wider = document.documentElement.scrollWidth - width
  if (wider > 0) found.add(`page is ${wider}px too wide`)
  for (const e of document.querySelectorAll('main *, header *, nav *')) {
    const r = e.getBoundingClientRect()
    // Rows that scroll sideways are meant to run past the edge.
    if (!r.width || e.children.length || e.closest('.no-scrollbar, [aria-hidden]') || getComputedStyle(e).visibility === 'hidden') continue
    if (r.right > width + 1) found.add(`"${name(e)}" sticks out ${Math.round(r.right - width)}px`)
  }
  if (phone) {
    for (const e of document.querySelectorAll('main :is(button, a, input, select), header :is(button, a), nav a')) {
      const r = e.getBoundingClientRect()
      if (r.width && (r.height < 24 || r.width < 24)) found.add(`"${name(e)}" is only ${Math.round(r.width)}x${Math.round(r.height)}`)
    }
  }
  return [...found].slice(0, 8)
}

/** Every screen at each width: no errors, nothing sticking out, nothing too small. Leaves screenshots to look at. */
export async function screens(browser, folder, data, theme, widths) {
  await Promise.all(
    widths.map(async (width) => {
      const phone = width < 600
      const p = await open(browser, { viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' })
      await p.addInitScript((t) => {
        localStorage.setItem('wv2_theme', t)
        localStorage.setItem('wv2_view', location.search.includes('view=list') ? 'list' : 'grid')
      }, theme)
      const problems = []
      // Blocked catalogue and artwork requests are expected.
      p.on('console', (m) => m.type() === 'error' && !m.text().includes('Failed to load resource') && problems.push(m.text().slice(0, 200)))
      p.on('response', (r) => r.status() >= 400 && r.url().startsWith(`${APP}/api/`) && problems.push(`${r.status()} from ${new URL(r.url()).pathname}`))
      const sorry = p.getByText(/Couldn't load your vault|This vault is private|This screen didn't load/)
      for (const route of ROUTES[data]) {
        await p.goto(APP + route)
        await p.locator('main').waitFor()
        await wait(1200)
        if (await sorry.count()) problems.push(`${route}: shows "${await sorry.first().textContent()}"`)
        problems.push(...(await p.evaluate(measure, phone)).map((x) => `${route}: ${x}`))
        await p.screenshot({ path: join(folder, `${data}-${theme}-${width}${route.replace(/[/?=]/g, '_')}.png`) })
      }
      problems.push(...p.errors)
      ok(`${data} data, ${theme}, ${width}px: ${ROUTES[data].length} screens`, !problems.length, problems.join(' | '))
      await p.context().close()
    }),
  )
}
