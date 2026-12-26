#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { exportFile, gzipSize, overBudget } from './index.mjs'

// Run from the repository root: `node tooling/size-check/cli.mjs`.
const budgets = JSON.parse(readFileSync(join('tooling', 'size-check', 'budgets.json'), 'utf8'))
const measured = {}
for (const name of Object.keys(budgets)) {
  const [scope, pkg, ...rest] = name.split('/')
  const subpath = rest.length > 0 ? `./${rest.join('/')}` : '.'
  const file = exportFile(join('packages', pkg), subpath)
  if (scope === '@authward' && file) measured[name] = gzipSize(file)
}

const width = Math.max(...Object.keys(budgets).map((name) => name.length))
for (const [name, budget] of Object.entries(budgets)) {
  const size = measured[name]
  const shown = size === undefined ? 'missing' : `${(size / 1024).toFixed(1)} KB`
  process.stdout.write(
    `${name.padEnd(width)}  ${shown.padStart(8)} / ${(budget / 1024).toFixed(1)} KB\n`,
  )
}

const problems = overBudget(measured, budgets)
if (problems.length > 0) {
  process.stderr.write('These browser entries are over their gzip size budget:\n')
  for (const problem of problems) process.stderr.write(`  ${problem}\n`)
  process.stderr.write(
    'Shrink them, or raise the budget in tooling/size-check/budgets.json with a reason.\n',
  )
  process.exit(1)
}
process.stdout.write(
  `Size check passed: ${Object.keys(budgets).length} browser entries are within budget.\n`,
)
