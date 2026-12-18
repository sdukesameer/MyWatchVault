/**
 * Server-only environment access. Never import this from src/: it reads
 * secrets, and scripts/check-bundle-secrets.mjs fails the build if any of
 * these names reach the client bundle.
 */

const read = (name: string) => (process.env[name] ?? '').trim()

export const env = {
  /** Local `vite dev`, where the functions run inside the dev server. */
  get isDev() {
    return read('WATCHVAULT_DEV') === '1' || read('NETLIFY_DEV') === 'true'
  },
  get databaseUrl() {
    const url = read('TURSO_DATABASE_URL')
    if (url) return url
    if (this.isDev) return 'file:.data/watchvault.db'
    throw new Error('TURSO_DATABASE_URL is not set. Add it in Netlify → Site configuration → Environment variables.')
  },
  get databaseAuthToken() {
    return read('TURSO_AUTH_TOKEN') || undefined
  },
  get adminPasscode() {
    return read('ADMIN_PASSCODE')
  },
  /** Optional. Without it the session key is derived from the passcode. */
  get sessionSecret() {
    return read('SESSION_SECRET')
  },
  /**
   * Anyone may read the vault unless PUBLIC_READ=false. That was v1's
   * behaviour (a shareable, read-only vault) and is kept as the default.
   */
  get publicRead() {
    const v = read('PUBLIC_READ').toLowerCase()
    return !(v === 'false' || v === '0' || v === 'no')
  },
  get tmdbKey() {
    return read('TMDB_API_KEY')
  },
  ai: {
    get gemini() {
      return read('GEMINI_API_KEY')
    },
    get groq() {
      return read('GROQ_API_KEY')
    },
    get openrouter() {
      return read('OPENROUTER_API_KEY')
    },
    get cohere() {
      return read('COHERE_API_KEY')
    },
    get order() {
      return read('AI_PROVIDER_ORDER')
    },
  },
}
