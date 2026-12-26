#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findNodeOnly, findNodeOnlyInSvelte } from './index.mjs'

// Entries built for Node on purpose, inside packages that are otherwise runtime-neutral.
const NODE_ENTRIES = new Set(['packages/desktop/dist/electron.js'])
// Runtime-neutral browser UI packages built without tsdown (ng-packagr and svelte-package).
const EXTRA_NEUTRAL = new Set(['packages/angular-ui', 'packages/svelte-ui'])

const packages = readdirSync('packages').map((name) => join('packages', name).replaceAll('\\', '/'))
const neutral = packages.filter((dir) => {
  if (EXTRA_NEUTRAL.has(dir)) return true
  const config = join(dir, 'tsdown.config.ts')
  return existsSync(config) && /platform:\s*'neutral'/.test(readFileSync(config, 'utf8'))
})

const problems = []
for (const dir of neutral) {
  const dist = join(dir, 'dist')
  if (!existsSync(dist)) {
    problems.push(`${dir}: not built, run pnpm build first`)
    continue
  }
  for (const file of readdirSync(dist, { recursive: true })) {
    const path = join(dist, String(file)).replaceAll('\\', '/')
    if (NODE_ENTRIES.has(path)) continue
    let findings = null
    if (path.endsWith('.js') || path.endsWith('.mjs')) {
      findings = findNodeOnly(readFileSync(path, 'utf8'))
    } else if (path.endsWith('.svelte')) {
      findings = findNodeOnlyInSvelte(readFileSync(path, 'utf8'))
    }
    if (!findings) continue
    for (const found of findings) {
      problems.push(`${path}:${found.line} uses ${found.what}`)
    }
  }
}

if (problems.length > 0) {
  console.error('These packages must run on Node, Bun, Deno, browsers and edge runtimes alike:')
  for (const problem of problems) console.error(`  ${problem}`)
  process.exit(1)
}
console.log(`Runtime check passed: ${neutral.length} packages use only web-standard APIs.`)
