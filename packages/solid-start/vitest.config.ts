import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'solid-start',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
