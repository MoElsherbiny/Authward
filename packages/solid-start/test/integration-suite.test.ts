import { fileURLToPath } from 'node:url'
import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import { solidStart } from '@solidjs/start/config'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll } from 'vitest'

// SolidStart itself, serving the app in `test/app`.
let server: ViteDevServer
const baseOf = ({ resolvedUrls }: ViteDevServer): string =>
  (resolvedUrls?.local[0] ?? '').replace(/\/$/, '')

beforeAll(async () => {
  const root = fileURLToPath(new URL('./app', import.meta.url))
  process.chdir(root)
  server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [solidStart({ middleware: './src/middleware.ts' })],
    server: { host: '127.0.0.1', port: 0, fs: { strict: false } },
  })
  await server.listen()
  // The first request compiles the app, which can take longer than one test may.
  await fetch(`${baseOf(server)}/me`)
}, 60_000)
afterAll(() => server.close())

runIntegrationSuite({
  name: 'solid-start',
  protectedPath: '/me',
  make: () => ({ fetch: forwardTo(baseOf(server)) }),
})
