import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'drizzle',
    // PGlite and real databases start slowly when CI runs every package at once.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
