import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  fixedExtension: false,
  clean: true,
  sourcemap: true,
  deps: { neverBundle: ['@authward/core', '@authward/node'] },
})
