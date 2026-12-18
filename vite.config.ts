import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readdirSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'

/**
 * Runs the Netlify Functions inside the Vite dev server, so `npm run dev` is
 * the whole app with no netlify-cli. Each function's `config.path` is matched
 * the way Netlify matches it ('*' = the rest of the path). Modules load through
 * Vite's SSR loader, so editing a function takes effect on the next request.
 */
function netlifyFunctions(): Plugin {
  const dir = fileURLToPath(new URL('./netlify/functions', import.meta.url))
  const toRegex = (p: string) => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')

  async function routes(server: ViteDevServer) {
    const out: { re: RegExp; file: string }[] = []
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
      const mod = await server.ssrLoadModule(`${dir}/${f}`)
      const paths = mod.config?.path
      for (const p of Array.isArray(paths) ? paths : paths ? [paths] : []) out.push({ re: toRegex(p), file: `${dir}/${f}` })
    }
    // Exact paths before wildcards, as Netlify does.
    return out.sort((a, b) => Number(a.re.source.includes('.*')) - Number(b.re.source.includes('.*')))
  }

  return {
    name: 'watchvault-netlify-functions',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
        if (!url.pathname.startsWith('/api/')) return next()
        try {
          const match = (await routes(server)).find((r) => r.re.test(url.pathname))
          if (!match) {
            res.statusCode = 404
            return res.end('{"error":"not_found"}')
          }
          const mod = await server.ssrLoadModule(match.file)
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const headers = new Headers()
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
          const request = new Request(url, {
            method: req.method,
            headers,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
          })
          const response: Response = await mod.default(request, {})
          res.statusCode = response.status
          response.headers.forEach((v, k) => k !== 'set-cookie' && res.setHeader(k, v))
          const cookies = response.headers.getSetCookie()
          if (cookies.length) res.setHeader('set-cookie', cookies)
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (err) {
          console.error(err)
          res.statusCode = 500
          res.end(JSON.stringify({ error: 'dev_server_error', detail: String(err) }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Functions read secrets from process.env, as on Netlify. `.env` is gitignored.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''), { WATCHVAULT_DEV: '1' })
  return {
    plugins: [react(), tailwindcss(), netlifyFunctions()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
      },
    },
    server: { port: 5173 },
    build: { target: 'es2022', sourcemap: false },
    test: { include: ['shared/**/*.test.ts', 'src/**/*.test.ts', 'netlify/**/*.test.ts'] },
  }
})
