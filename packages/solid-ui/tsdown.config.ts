import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  clean: true,
  sourcemap: true,
  deps: { neverBundle: ['solid-js', '@solidjs/web', '@solidjs/h'] },
})
