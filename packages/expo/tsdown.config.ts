import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/react.ts', 'src/server.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  fixedExtension: false,
  deps: { neverBundle: [/^@authward\/client/, '@authward/core', 'zod'] },
  clean: true,
  sourcemap: true,
})
