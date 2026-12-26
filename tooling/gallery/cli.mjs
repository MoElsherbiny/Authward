#!/usr/bin/env node
// Usage: pnpm gallery:export <out.json>
// Writes the React UI gallery for the docs site. Run the react-ui tests first if a screen changed.
import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { authwardStyles } from '@authward/ui-core'
import { buildGallery } from './index.mjs'

const out = process.argv[2]
if (!out?.endsWith('.json')) {
  console.error('Usage: pnpm gallery:export <out.json>')
  process.exit(1)
}
const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '../../packages/react-ui/test/__gallery__')
const gallery = await buildGallery(dir, authwardStyles)
await writeFile(out, `${JSON.stringify(gallery)}\n`)
console.log(`Wrote ${gallery.screens.length} screens to ${out}`)
