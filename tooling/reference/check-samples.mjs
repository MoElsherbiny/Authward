#!/usr/bin/env node
// Type-checks the TypeScript samples in the docs, READMEs and skills. Needs built packages.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { markdownFiles } from './markdown-files.mjs'
import { checkSamples } from './sample-check.mjs'

const root = process.cwd()
if (!existsSync(join(root, 'packages/core/dist'))) {
  console.error('The samples are checked against the built packages. Run pnpm build first.')
  process.exit(1)
}

const { compiled, fragments, problems } = checkSamples(root, markdownFiles(root))
if (problems.length > 0) {
  console.error('These code samples do not compile:')
  for (const line of problems) console.error(`  ${line}`)
  process.exit(1)
}
console.log(`${compiled} code samples compile, fragments that can't: ${fragments.length}`)
for (const { file, line, reason } of fragments) console.log(`  ${file}:${line}: ${reason}`)
