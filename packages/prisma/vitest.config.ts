import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'prisma',
    testTimeout: 30_000,
    hookTimeout: 60_000,
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    globalSetup: ['test/generate-clients.ts'],
  },
})
