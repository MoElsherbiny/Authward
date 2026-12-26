import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'email-templates',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
  },
})
