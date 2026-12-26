import { fileURLToPath } from 'node:url'
import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import { dev } from 'astro'
import { afterAll, beforeAll, vi } from 'vitest'

// Astro itself, serving the app in `test/app`.
let server: Awaited<ReturnType<typeof dev>>
beforeAll(async () => {
  // Astro turns its own dev server off when it finds itself inside Vitest.
  vi.stubEnv('VITEST', undefined)
  server = await dev({
    root: fileURLToPath(new URL('./app', import.meta.url)),
    configFile: false,
    logLevel: 'error',
    output: 'server',
    // Astro refuses forms from other origins and servers, which OAuth token requests are.
    security: { checkOrigin: false },
    server: { host: '127.0.0.1', port: 0 },
    vite: { server: { fs: { strict: false } } },
  })
  vi.unstubAllEnvs()
  // The first request compiles the app, which can take longer than one test may.
  await fetch(`http://127.0.0.1:${server.address.port}/me`)
}, 60_000)
afterAll(() => server.stop())

runIntegrationSuite({
  name: 'astro',
  protectedPath: '/me',
  make: () => ({ fetch: forwardTo(`http://127.0.0.1:${server.address.port}`) }),
})
