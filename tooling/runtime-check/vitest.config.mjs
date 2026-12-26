import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { name: 'runtime-check', include: ['*.test.mjs'] },
})
