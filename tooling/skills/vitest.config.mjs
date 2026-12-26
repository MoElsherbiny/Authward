import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { name: 'skills-tool', include: ['*.test.mjs'] },
})
