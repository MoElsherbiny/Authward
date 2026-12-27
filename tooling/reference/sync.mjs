#!/usr/bin/env node
// Writes the API reference under docs/reference from the source, or with --check fails when
// it is stale or when anything public has no description.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { evidenceProblems, listSourceFiles } from './evidence.mjs'
import { collect, gaps, render } from './index.mjs'
import { markdownFiles } from './markdown-files.mjs'
import { readIfThere } from './read-if-there.mjs'
import { findSampleProblems } from './samples.mjs'

const root = process.cwd()
const check = process.argv.includes('--check')
const reference = collect(root)
const missing = gaps(reference, readFileSync(join(root, 'docs/reference/errors.md'), 'utf8'))
const stale = []
for (const [path, text] of Object.entries(render(reference))) {
  const file = join(root, path)
  if (readIfThere(file) === text) continue
  if (check) stale.push(path)
  else writeFileSync(file, text)
}

if (missing.length > 0) {
  console.error('These public parts have no description:')
  for (const line of missing) console.error(`  ${line}`)
}
if (stale.length > 0) {
  console.error('The reference is out of date. Run pnpm reference:sync:')
  for (const path of stale) console.error(`  ${path}`)
}
const samples = findSampleProblems(markdownFiles(root), reference)
if (samples.length > 0) {
  console.error('These code samples do not match the packages:')
  for (const line of samples) console.error(`  ${line}`)
}

/** Every source file and manifest as one text, to look names up in. */
function sourceText() {
  return listSourceFiles(root)
    .map((file) => readFileSync(join(root, file), 'utf8'))
    .join('\n')
}

const evidence = evidenceProblems(readFileSync(join(root, 'docs/security/asvs.md'), 'utf8'), {
  exists: (path) => existsSync(join(root, path)),
  source: sourceText(),
})
if (evidence.length > 0) {
  console.error('docs/security/asvs.md cites evidence that does not exist:')
  for (const line of evidence) console.error(`  ${line}`)
}
if (evidence.length > 0) process.exit(1)
if (missing.length > 0 || stale.length > 0 || samples.length > 0) process.exit(1)
const counts = `${reference.api.length} entry points, ${reference.endpoints.length} endpoints, ${reference.events.length} events, ${reference.codes.length} error codes`
console.log(`Reference ${check ? 'is current' : 'written'}: ${counts}.`)
