import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Dev only: serves /api/* with the same handlers Vercel runs. */
const devApi = (): Plugin => ({
  name: 'dev-api',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const name = req.url?.match(/^\/api\/(admin|partner|payments)(\?|$)/)?.[1]
      if (!name) return next()
      try {
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(chunk as Buffer)
        const { default: handler } = await server.ssrLoadModule(`/server/${name}.ts`)
        const response: Response = await handler(new Request(`http://localhost${req.url}`, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        }))
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(await response.text())
      } catch (err) {
        next(err)
      }
    })
  },
})

export default defineConfig(({ mode }) => {
  // Server-side variables for the dev API; nothing without VITE_ reaches the browser.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''))
  return { plugins: [react(), devApi()] }
})
