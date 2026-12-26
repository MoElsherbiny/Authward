import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'elysia',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
