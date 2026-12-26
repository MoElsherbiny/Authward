import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'nestjs',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    testTimeout: 15_000,
  },
})
