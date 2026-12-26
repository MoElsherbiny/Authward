import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { name: 'link-check', include: ['*.test.mjs'] },
})
