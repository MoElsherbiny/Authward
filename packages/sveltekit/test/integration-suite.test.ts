import { rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import { VERSION } from '@sveltejs/kit'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll } from 'vitest'

// SvelteKit itself, serving the app in `test/app`.
let server: ViteDevServer
// Kit 2 refuses a form from another origin before Authward sees it, and the suite posts as
// `http://app.test`, so its check is off. It reads that from a file, which Kit 3 won't start with.
const kit2Config = VERSION.startsWith('2.')
  ? fileURLToPath(new URL('./app/svelte.config.js', import.meta.url))
  : undefined
const baseOf = ({ resolvedUrls }: ViteDevServer): string =>
  (resolvedUrls?.local[0] ?? '').replace(/\/$/, '')

beforeAll(async () => {
  const root = fileURLToPath(new URL('./app', import.meta.url))
  process.chdir(root)
  if (kit2Config)
    writeFileSync(kit2Config, 'export default { kit: { csrf: { checkOrigin: false } } }')
  // Loaded only now, since Kit 2 remembers the folder it was imported in.
  const { sveltekit } = await import('@sveltejs/kit/vite')
  server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [sveltekit()],
    server: { host: '127.0.0.1', port: 0, fs: { strict: false } },
  })
  await server.listen()
  // The first request compiles the app, which can take longer than one test may.
  await fetch(`${baseOf(server)}/me`)
}, 60_000)
afterAll(async () => {
  await server.close()
  if (kit2Config) rmSync(kit2Config)
})

runIntegrationSuite({
  name: 'sveltekit',
  protectedPath: '/me',
  make: () => ({ fetch: forwardTo(baseOf(server)) }),
})
