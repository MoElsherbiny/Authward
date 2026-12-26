import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  clean: true,
  sourcemap: true,
  deps: { neverBundle: ['react', 'react/jsx-runtime'] },
  // The screens use hooks, so Next.js and other React Server Components apps treat them as
  // client components.
  banner: { js: "'use client'" },
})
