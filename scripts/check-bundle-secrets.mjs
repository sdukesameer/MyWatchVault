#!/usr/bin/env node
// Fails the build if server-only code or secret names leaked into the browser bundle.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = new URL('../dist/assets/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const FORBIDDEN = ['TMDB_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'COHERE_API_KEY', 'TURSO_AUTH_TOKEN', 'ADMIN_PASSCODE', 'SESSION_SECRET', 'api_key=', 'x-goog-api-key']
const hits = []
for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(join(dir, f), 'utf8')
  for (const word of FORBIDDEN) if (text.includes(word)) hits.push(`${f}: ${word}`)
}
if (hits.length) {
  console.error('\n✖ check-bundle-secrets: server-only names found in the client bundle:\n  ' + hits.join('\n  ') + '\n')
  process.exit(1)
}
console.log('✔ check-bundle-secrets: no server-only names in the client bundle.')
