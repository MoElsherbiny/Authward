import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'vue-ui',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    testTimeout: 20_000,
  },
})
