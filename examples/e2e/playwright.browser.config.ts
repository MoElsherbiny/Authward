import { defineConfig, devices } from '@playwright/test'

const port = 4115

// Real browsers against the Next.js example: Chromium, Firefox and WebKit (Safari's engine).
// CI runs this in the official Playwright image, which ships all three browsers.
export default defineConfig({
  testDir: './browser',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CIRCLECI
    ? [['list'], ['junit', { outputFile: 'test-results/browser-junit.xml' }]]
    : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: `pnpm --dir ../next-app start --port ${port}`,
    url: `http://localhost:${port}/auth/sign-in`,
    env: { PORT: String(port), AUTH_URL: `http://localhost:${port}` },
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
