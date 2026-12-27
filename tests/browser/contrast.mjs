import { readFileSync } from 'node:fs'
import { ok } from './helpers.mjs'

const tokens = (block) => Object.fromEntries([...block.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))

/** "#rrggbb" or "rgb(r g b / a)" as [r, g, b, a]. */
function parse(value) {
  if (value.startsWith('#')) return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).concat(1)
  return value.match(/rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/).slice(1).map(Number)
}
const over = (top, base, alpha = top[3]) => [0, 1, 2].map((i) => top[i] * alpha + base[i] * (1 - alpha)).concat(1)
const linear = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
const luminance = (c) => linear(c).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
function ratio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}
function lab(c) {
  const [r, g, b] = linear(c)
  const f = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116)
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.9505)
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722)
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.089)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const difference = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]))

/** Reads the colour tokens and checks every pair the app draws, in both themes. */
export function contrast(cssFile) {
  console.log('\nColours')
  const css = readFileSync(cssFile, 'utf8')
  const dark = tokens(css.match(/@theme\s*{([\s\S]*?)@keyframes/)[1])
  const light = { ...dark, ...tokens(css.match(/\[data-theme='light'\]\s*{([\s\S]*?)}/)[1]) }

  for (const [theme, values] of Object.entries({ dark, light })) {
    const low = []
    const need = (name, value, min) => value < min && low.push(`${name} ${value.toFixed(2)}, needs ${min}`)
    const c = (name) => parse(values[name])
    const statuses = ['watching', 'plan', 'completed', 'hold', 'dropped']

    for (const name of ['bg', 'bg-2', 'surface', 'surface-2']) {
      const base = c(name)
      const selected = over(c('selected'), base)
      for (const text of ['ink', 'ink-2', 'ink-3', 'accent-ink']) need(`${text} on ${name}`, ratio(c(text), base), 4.5)
      for (const text of ['ink', 'ink-2', 'ink-3']) need(`${text} on selected ${name}`, ratio(c(text), selected), 4.5)
      for (const s of statuses) {
        need(`${s} text on ${name}`, ratio(c(s), base), 4.5)
        need(`${s} badge on ${name}`, ratio(c(s), over(c(s), base, 0.1)), 4.5)
        need(`${s} dot on selected ${name}`, ratio(c(s), selected), 3)
      }
      need(`accent fill on ${name}`, ratio(c('accent'), base), 3)
      need(`aired tick on ${name}`, ratio(over(c('tick'), base), over(c('track'), base)), 1.5)
      need(`selected on ${name}`, ratio(selected, base), 1.12)
      need(`hover on ${name}`, ratio(over(c('hover'), base), base), 1.06)
    }
    need('chart bar on surface', ratio(c('bar'), c('surface')), 3)
    need('text on accent', ratio(c('on-accent'), c('accent')), 4.5)
    need('bar hover', ratio(c('bar-hover'), c('bar')), 1.3)
    const marks = [...statuses, 'accent']
    marks.forEach((a, i) => marks.slice(i + 1).forEach((b) => need(`${a} and ${b} look alike:`, difference(c(a), c(b)), 20)))
    ok(`${theme} theme: text, badges, ticks and charts are readable`, !low.length, low.join(' | '))
  }
}
