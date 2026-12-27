#!/usr/bin/env node
// Fails the build if the menu bars lose their blur. The minifier keeps only the last of a prefixed pair,
// and with just the -webkit- one, Chrome shows the page straight through the bars.
import { readFileSync, readdirSync } from 'node:fs'

const dir = new URL('../dist/assets/', import.meta.url)
const css = readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n')
for (const rule of ['backdrop-filter', '-webkit-backdrop-filter']) {
  if (!new RegExp(`\\.glass\\{([^}]*;)?${rule}:blur`).test(css)) {
    console.error(`\n✖ check-css: .glass has no ${rule} in the built CSS.\n`)
    process.exit(1)
  }
}
console.log('✔ check-css: the menu bars keep their blur in every browser.')
