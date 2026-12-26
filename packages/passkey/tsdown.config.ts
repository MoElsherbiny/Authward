import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/client.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  deps: {
    neverBundle: ['@authward/core', '@simplewebauthn/server', '@simplewebauthn/browser', 'zod'],
  },
  clean: true,
  sourcemap: true,
})
