import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { name: 'pack-check', include: ['*.test.mjs'] },
})
