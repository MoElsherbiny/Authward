import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { name: 'size-check', include: ['*.test.mjs'] },
})
