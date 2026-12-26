import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'angular',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
  },
})
