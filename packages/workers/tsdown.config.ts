import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  deps: { neverBundle: ['@authward/core', '@authward/kysely', 'kysely'] },
  clean: true,
  sourcemap: true,
})
