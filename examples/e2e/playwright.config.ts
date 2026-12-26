import { randomBytes } from 'node:crypto'
import { defineConfig } from '@playwright/test'
import { APPS, type ExampleApp, STARTERS } from './apps'

const apps = [...APPS, ...STARTERS]
// Each run makes its own secret, so none sits in the repository.
const secret = randomBytes(32).toString('base64url')

function environment(app: ExampleApp): Record<string, string> {
  return {
    PORT: String(app.port),
    AUTH_URL: `http://localhost:${app.port}`,
    // The Hono example seeds demo data for the admin dashboard test.
    ...(app.name === 'hono'
      ? { SEED_DEMO: '1', DEMO_ADMIN_PASSWORD: 'correct horse battery' }
      : {}),
    ...(app.databaseUrl === undefined
      ? {}
      : {
          AUTH_SECRET: secret,
          DATABASE_URL: app.databaseUrl,
          // Lets `wrangler dev` read the secret from here instead of a .dev.vars file.
          CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true',
          WRANGLER_SEND_METRICS: 'false',
        }),
  }
}

// The tests drive each app over HTTP with Playwright's request API. No browser is
// needed, which keeps CI quick and free.
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  reporter: process.env.CIRCLECI
    ? [['list'], ['junit', { outputFile: 'test-results/junit.xml' }]]
    : process.env.CI
      ? 'github'
      : 'list',
  projects: apps.map((app) => ({
    name: app.name,
    testMatch: STARTERS.includes(app)
      ? 'starters.spec.ts'
      : /(auth-flow|admin-dashboard)\.spec\.ts/,
    use: {
      baseURL: `http://localhost:${app.port}`,
      extraHTTPHeaders: { origin: `http://localhost:${app.port}` },
    },
  })),
  webServer: apps.map((app) => ({
    command: app.command,
    url: `http://localhost:${app.port}${app.ready}`,
    env: environment(app),
    reuseExistingServer: !process.env.CI,
    // The Next.js starter builds before it starts.
    timeout: STARTERS.includes(app) ? 180_000 : 60_000,
  })),
})
