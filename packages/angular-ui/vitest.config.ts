import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'angular-ui',
    environment: 'happy-dom',
    testTimeout: 20_000,
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    // Tests run against the ng-packagr build; its source maps point coverage back at src.
    coverage: { include: ['dist/**/*.mjs'] },
  },
})
