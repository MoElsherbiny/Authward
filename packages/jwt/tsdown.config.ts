import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/verify.ts', 'src/resource.ts', 'src/client.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  deps: { neverBundle: ['@authward/core', 'jose', 'zod'] },
  clean: true,
  sourcemap: true,
})
