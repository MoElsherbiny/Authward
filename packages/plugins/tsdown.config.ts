import { defineConfig } from 'tsdown'

export default defineConfig({
  // One entry per plugin, so an app that imports one does not bundle the others.
  entry: ['src/index.ts', 'src/client.ts', 'src/*/index.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  deps: { neverBundle: ['@authward/core', 'zod'] },
  clean: true,
  sourcemap: true,
})
