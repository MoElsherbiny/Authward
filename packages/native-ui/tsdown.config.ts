import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  clean: true,
  sourcemap: true,
  deps: { neverBundle: ['react', 'react/jsx-runtime', 'react-native'] },
})
