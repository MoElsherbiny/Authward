import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/client.ts'],
  format: 'esm',
  dts: true,
  platform: 'node',
  fixedExtension: false,
  deps: {
    neverBundle: [
      '@authward/core',
      '@authward/plugins',
      '@node-saml/node-saml',
      '@xmldom/xmldom',
      'zod',
    ],
  },
  clean: true,
  sourcemap: true,
})
