import { writeFile } from 'node:fs/promises'
import { defineConfig } from 'tsdown'
import { authwardStyles } from './src/styles.ts'

export default defineConfig({
  entry: ['src/index.ts', 'src/locales/*.ts'],
  format: 'esm',
  dts: true,
  platform: 'neutral',
  clean: true,
  sourcemap: true,
  // The same stylesheet as a file, for apps that link it themselves.
  onSuccess: () => writeFile(new URL('dist/styles.css', import.meta.url), authwardStyles),
})
