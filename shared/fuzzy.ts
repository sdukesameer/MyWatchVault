/** Lower case, without accents or punctuation. Words stay apart: "the r" is not in "Mother". */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’`]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()

/** Typos to go from one word to the other: a letter added, missing, wrong, or swapped with its neighbour. */
function typos(a: string, b: string): number {
  let older: number[] = []
  let last = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1)
    }
    older = last
    last = row
  }
  return last[b.length]
}

/** Short words get no leeway: one letter turns "war" into "car". */
const allowed = (length: number) => (length < 4 ? 0 : length < 8 ? 1 : 2)

/** Typos between what was typed and a word, or the start of it while it is still being typed. Infinity: not the same word. */
function distance(typed: string, word: string): number {
  if (word.startsWith(typed)) return 0
  // By the shorter of the two, or "them" would match every "The …".
  const max = allowed(Math.min(typed.length, word.length))
  if (!max || word.length < typed.length - max) return Infinity
  const n = Math.min(typos(typed, word), typos(typed, word.slice(0, typed.length)))
  return n <= max ? n : Infinity
}

/** "severance season 2" is about Severance. */
export const withoutSeason = (s: string) => s.replace(/\s+season\s+\d+$/i, '')

/**
 * How close a title is to what was typed: 1 for the same words, a little less for each typo, 0 when it
 * isn't a match. Every longer word has to be found; short ones ("teh", "of") may be missed.
 */
export function closeness(typed: string, title: string): number {
  const t = fold(title)
  const inTitle = t.split(' ')
  let q = withoutSeason(fold(typed))
  // A year typed after the name helps to find it, but few titles contain it.
  const year = q.match(/ (?:19|20)\d\d$/)?.[0].trim()
  const spareYear = year && !inTitle.includes(year)
  if (spareYear) q = q.slice(0, -5)
  if (!q || !t) return 0
  const words = q.split(' ')
  // A number is never a typo: "toy story 3" is not Toy Story 4.
  if (words.some((w) => /\d/.test(w) && !inTitle.includes(w))) return 0
  let wrong = spareYear ? 0.5 : 0
  let long = 0
  for (const w of words) {
    const best = Math.min(...inTitle.map((x) => distance(w, x)))
    if (w.length >= 4) {
      long++
      wrong += best
    } else if (best) wrong += 1
  }
  // Also as one run of letters, for "spidrman" and "Spider-Man". Too loose for less: "them" is near "theg…".
  const run = q.replaceAll(' ', '')
  const joined = run.length < 6 ? Infinity : distance(run, t.replaceAll(' ', ''))
  const least = Math.min(wrong, joined)
  if (!long || !Number.isFinite(least)) return 0
  // Among equals, the title with the fewest words left over comes first.
  const spare = Math.max(0, inTitle.length - words.length)
  return Math.max(0.05, 1 - least / (q.length + 1) - Math.min(spare, 20) * 0.005)
}

/** What was typed, with each misspelled word taken from `name`. Null when nothing in it needed correcting, or not all of it could be. */
export function corrected(typed: string, name: string): string | null {
  const known = fold(name).split(' ')
  let changed = false
  let lost = false
  const words = fold(typed).split(' ').map((w) => {
    if (known.some((k) => k.startsWith(w))) return w
    const [best] = known.map((k) => ({ k, n: distance(w, k) })).sort((a, b) => a.n - b.n)
    if (!Number.isFinite(best.n)) lost = true
    changed = true
    return best.k
  })
  return changed && !lost ? words.join(' ') : null
}

/** The titles closest to what was typed, best first. */
export function closest<T extends { title: string }>(typed: string, titles: T[]): T[] {
  return titles
    .map((t) => ({ t, near: closeness(typed, t.title) }))
    .filter((x) => x.near > 0)
    .sort((a, b) => b.near - a.near)
    .map((x) => x.t)
}
