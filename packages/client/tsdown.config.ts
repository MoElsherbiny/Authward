import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/one-tap.ts',
    'src/react.ts',
    'src/vue.ts',
    'src/svelte.ts',
    'src/solid.ts',
  ],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  deps: { neverBundle: ['react', 'vue', 'solid-js', '@authward/core'] },
  clean: true,
  sourcemap: true,
})
