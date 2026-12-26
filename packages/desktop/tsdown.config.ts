import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/react.ts', 'src/electron.ts', 'src/tauri.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  fixedExtension: false,
  deps: { neverBundle: [/^@authward\/client/, '@authward/expo', /^node:/] },
  clean: true,
  sourcemap: true,
})
