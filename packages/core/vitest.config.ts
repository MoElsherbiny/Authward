import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'core',
    testTimeout: 15_000,
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
