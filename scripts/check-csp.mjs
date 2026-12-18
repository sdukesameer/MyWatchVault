#!/usr/bin/env node
// Fails the build if the production CSP is missing from dist/ or has been loosened.
import { existsSync, readFileSync } from 'node:fs'

const file = new URL('../dist/_headers', import.meta.url)
const fail = (m) => (console.error(`\n✖ check-csp: ${m}\n`), process.exit(1))
if (!existsSync(file)) fail('dist/_headers is missing — production would ship without a CSP.')
const policy = readFileSync(file, 'utf8').match(/^\s*Content-Security-Policy:\s*(.+)$/m)?.[1] ?? ''
const directive = (name) => policy.match(new RegExp(`${name}\\s+([^;]+)`))?.[1]?.trim()
if (directive('script-src') !== "'self'") fail(`script-src must be exactly 'self', found "${directive('script-src')}"`)
if (directive('connect-src') !== "'self'") fail(`connect-src must be exactly 'self', found "${directive('connect-src')}"`)
for (const d of ['default-src', 'object-src', 'base-uri', 'frame-ancestors']) if (!directive(d)) fail(`missing ${d}`)
console.log("✔ check-csp: production CSP is strict (script-src 'self', connect-src 'self').")
