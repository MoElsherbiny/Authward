import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'cli',
    // Loading configs with jiti and starting PGlite is slow on a busy machine.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
