import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { name: 'line-check', include: ['*.test.mjs'] },
})
