#!/usr/bin/env node
// Writes jsr.json for every runtime-neutral package, or with --check fails when one is stale.
// Nothing here publishes: a JSR release is a separate, deliberate step.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readIfThere } from '../reference/read-if-there.mjs'
import { jsrConfig, sameJson } from './config.mjs'

// test-utils is public on npm but excluded from JSR due to its optional Vitest test-runner peer;
// nuxt dynamically imports @authward/node (Node-only, not on JSR).
const EXCLUDED = new Set(['test-utils', 'nuxt'])

const check = process.argv.includes('--check')
const stale = []
let count = 0
for (const name of readdirSync('packages')) {
  const dir = join('packages', name)
  const file = join(dir, 'jsr.json')
  if (EXCLUDED.has(name)) {
    if (existsSync(file)) {
      if (check) stale.push(file)
      else rmSync(file)
    }
    continue
  }
  const tsdown = join(dir, 'tsdown.config.ts')
  if (!existsSync(tsdown) || !/platform:\s*'neutral'/.test(readFileSync(tsdown, 'utf8'))) continue
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const config = jsrConfig(pkg, (path) => existsSync(join(dir, path)))
  if (!config) continue
  count++
  const current = readIfThere(file)
  if (current && sameJson(JSON.parse(current), config)) continue
  if (check) stale.push(file)
  else writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`)
}

if (stale.length > 0) {
  console.error('These jsr.json files are out of date. Run pnpm jsr:sync:')
  for (const file of stale) console.error(`  ${file}`)
  process.exit(1)
}
console.log(`JSR config ${check ? 'is current' : 'written'} for ${count} packages.`)
