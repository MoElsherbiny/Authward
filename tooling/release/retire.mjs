#!/usr/bin/env node
// Marks the placeholder versions on npm as deprecated once a package has a real release, so
// nobody installs an empty one. Prints the commands; `--run` runs them. See RELEASING.md.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collectBootstrapManifests, lookupExisting, npmSpawnSpec } from './bootstrap.mjs'

// npm makes the first itself when a package that doesn't exist yet is staged. bootstrap.mjs
// makes the second.
const PLACEHOLDERS = ['0.0.0-stage', '0.0.0-bootstrap.0']

/**
 * The npm commands for these packages. `latestOf` gives the version a plain install gets. A
 * package that still installs a placeholder is left out, except the reserved name.
 */
export function retireCommands(manifests, latestOf) {
  return manifests.flatMap(({ name, reservationOnly }) => {
    const latest = reservationOnly ? undefined : latestOf(name)
    if (!reservationOnly && (!latest || PLACEHOLDERS.includes(latest))) return []
    const message = reservationOnly
      ? 'Reserved name with no code in it. Run npx @authward/cli instead.'
      : `Empty placeholder. Install ${name}@latest instead.`
    const deprecate = PLACEHOLDERS.map((version) => ['deprecate', `${name}@${version}`, message])
    return reservationOnly ? deprecate : [...deprecate, ['dist-tag', 'rm', name, 'bootstrap']]
  })
}

function main() {
  const commands = retireCommands(
    collectBootstrapManifests(),
    (name) => lookupExisting(name).version,
  )
  const failed = []
  for (const args of commands) {
    const shown = `npm ${args.map((arg) => (arg.includes(' ') ? `"${arg}"` : arg)).join(' ')}`
    process.stdout.write(`${shown}\n`)
    if (!process.argv.includes('--run')) continue
    const { command, args: spawned, cwd } = npmSpawnSpec(args, process.cwd())
    if (spawnSync(command, spawned, { cwd, stdio: 'inherit' }).status !== 0) failed.push(shown)
  }
  if (failed.length === 0) return
  process.stderr.write(`\nThese failed. Running this again is safe:\n${failed.join('\n')}\n`)
  process.exitCode = 1
}

const isEntry =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isEntry) main()
