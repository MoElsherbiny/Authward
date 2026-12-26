import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { missingTests } from './test-inventory.mjs'

const files = readFileSync(0, 'utf8').trim().split(/\s+/).filter(Boolean)
if (!files.length) process.exit(0)
const report = 'reports/execution.json'
const vitest = fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json')))
const run = spawnSync(process.execPath, [vitest, 'run', '--maxWorkers=2', ...files], {
  stdio: 'inherit',
  env: { ...process.env, CIRCLECI: 'true' },
})
if (run.status !== 0) process.exit(run.status ?? 1)
const { testResults } = JSON.parse(readFileSync(report, 'utf8'))
const missing = missingTests(files, testResults)
if (missing.length) {
  process.stderr.write(`Missing test reports for ${missing.join(', ')}\n`)
  process.exitCode = 1
}
