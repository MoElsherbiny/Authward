import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'saml',
    testTimeout: 30_000,
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
