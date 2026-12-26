#!/usr/bin/env node
// Fails when a change to a package has no changeset. A release pull request has none, because
// `pnpm version-packages` just turned them all into a new version, so it passes instead.
// Usage: node tooling/ci/changeset-status.mjs <base ref>
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** A release raises the shared version and leaves no changeset behind. */
export function isRelease(baseVersion, version, changesets) {
  return baseVersion !== version && changesets.length === 0
}

function main() {
  const base = process.argv[2] ?? 'origin/main'
  const manifest = 'packages/core/package.json'
  const shown = spawnSync('git', ['show', `${base}:${manifest}`], { encoding: 'utf8' })
  if (shown.status !== 0) throw new Error(`Could not read ${manifest} at ${base}: ${shown.stderr}`)
  const before = JSON.parse(shown.stdout).version
  const now = JSON.parse(readFileSync(manifest, 'utf8')).version
  const changesets = existsSync('.changeset')
    ? readdirSync('.changeset').filter((file) => file.endsWith('.md') && file !== 'README.md')
    : []
  if (isRelease(before, now, changesets)) {
    console.log(`Release from ${before} to ${now}: its changesets are in the changelogs.`)
    return
  }
  const cli = 'node_modules/@changesets/cli/bin.js'
  const args = [cli, 'status', '--verbose', `--since=${base}`]
  const run = spawnSync(process.execPath, args, { stdio: 'inherit' })
  process.exitCode = run.status ?? 1
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main()
