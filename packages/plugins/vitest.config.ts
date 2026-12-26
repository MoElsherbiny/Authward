import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'plugins',
    testTimeout: 20_000,
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
