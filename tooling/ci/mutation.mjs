#!/usr/bin/env node
// Core's mutation tests, split over CircleCI's parallel containers. One container needs about
// three hours for a full run, and CircleCI stops a job after one.
//
//   node tooling/ci/mutation.mjs run 0 8   the first of eight shares of the files
//   node tooling/ci/mutation.mjs score     the score of all shares, against `thresholds.break`
import { spawnSync } from 'node:child_process'
import { globSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { scoreOf, shardOf } from './mutation-shards.mjs'

const core = resolve(import.meta.dirname, '../../packages/core')
const shards = join(core, 'reports/shards')
const config = JSON.parse(readFileSync(join(core, 'stryker.config.json'), 'utf8'))

function filesToMutate() {
  const excluded = config.mutate.filter((glob) => glob.startsWith('!')).map((glob) => glob.slice(1))
  const included = config.mutate.filter((glob) => !glob.startsWith('!'))
  return globSync(included, { cwd: core, exclude: excluded }).map((file) => ({
    path: file.replaceAll('\\', '/'),
    weight: statSync(join(core, file)).size,
  }))
}

function run(index, total) {
  if (!(Number.isInteger(index) && index >= 0 && index < total))
    throw new Error('Pass the shard and the number of shards, such as "run 0 8".')
  mkdirSync(shards, { recursive: true })
  const settings = {
    ...config,
    mutate: shardOf(filesToMutate(), index, total),
    jsonReporter: { fileName: `reports/shards/${index}-of-${total}.json` },
    // The normal progress bar redraws itself, which fills a CI log.
    reporters: ['clear-text', 'progress-append-only', 'html', 'json'],
    // One share can score lower than the whole. `score` checks them together.
    thresholds: { ...config.thresholds, break: null },
  }
  const file = 'reports/stryker-shard.config.json'
  writeFileSync(join(core, file), JSON.stringify(settings))
  const args = ['--filter', '@authward/core', 'test:mutation', file, '--concurrency', '4']
  const windows = process.platform === 'win32'
  const { status } = spawnSync(windows ? 'pnpm.cmd' : 'pnpm', args, {
    stdio: 'inherit',
    shell: windows,
  })
  process.exitCode = status ?? 1
}

function score() {
  const names = readdirSync(shards).filter((name) => name.endsWith('.json'))
  const total = Number(/-of-(\d+)\.json$/.exec(names[0] ?? '')?.[1] ?? 0)
  const expected = Array.from({ length: total }, (_, index) => `${index}-of-${total}.json`)
  if (total === 0 || names.toSorted().join() !== expected.toSorted().join())
    throw new Error(`Expected one report per shard, found: ${names.join(', ') || 'none'}.`)
  const result = scoreOf(names.map((name) => JSON.parse(readFileSync(join(shards, name), 'utf8'))))
  const limit = config.thresholds.break
  const passed = result.score >= limit
  process.stdout.write(
    `Mutation score ${result.score.toFixed(2)}% (${result.detected} of ${result.valid}), needs ${limit}%.\n`,
  )
  process.exitCode = passed ? 0 : 1
}

const actions = { run, score }
const [name, ...numbers] = process.argv.slice(2)
const action = actions[name]
if (!action) throw new Error('Use "run" or "score".')
action(...numbers.map(Number))
