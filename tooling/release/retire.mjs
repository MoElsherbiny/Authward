#!/usr/bin/env node
// Marks the placeholder versions on npm as deprecated once a package has a real release, so
// nobody installs an empty one. Prints the commands that are left; `--run` runs them. npm asks
// for your approval of each one, so you can stop at any point and go on later. See RELEASING.md.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collectBootstrapManifests, npmSpawnSpec } from './bootstrap.mjs'

// npm makes the first itself when a package that doesn't exist yet is staged. bootstrap.mjs
// makes the second.
const PLACEHOLDERS = ['0.0.0-stage', '0.0.0-bootstrap.0']
// Covers both in one command, and no real version.
const RANGE = '0.0.0-0 - 0.0.0'

/**
 * The npm commands that are left for these packages. `lookup` gives what the registry has for a
 * name. A package that still installs a placeholder is left out, except the reserved name.
 */
export function retireCommands(manifests, lookup) {
  const deprecate = []
  const untag = []
  for (const { name, reservationOnly } of manifests) {
    const found = lookup(name)
    if (!found || (!reservationOnly && PLACEHOLDERS.includes(found['dist-tags'].latest))) continue
    const message = reservationOnly
      ? 'Reserved name with no code in it. Run npx @authward/cli instead.'
      : `Empty placeholder. Install ${name}@latest instead.`
    if (
      PLACEHOLDERS.some((version) => found.versions[version] && !found.versions[version].deprecated)
    )
      deprecate.push(['deprecate', `${name}@${RANGE}`, message])
    if (!reservationOnly && found['dist-tags'].bootstrap)
      untag.push(['dist-tag', 'rm', name, 'bootstrap'])
  }
  return [...deprecate, ...untag]
}

/** Runs the commands in order and gives how many succeeded. It stops at the first that fails. */
export function runUntilFailure(commands, run) {
  const failed = commands.findIndex((args) => !run(args))
  return failed === -1 ? commands.length : failed
}

async function readNpm(path) {
  const response = await fetch(`https://registry.npmjs.org/${path}`, {
    headers: { 'cache-control': 'no-cache' },
  })
  if (!response.ok) throw new Error(`npm answered ${response.status} for ${path}.`)
  return response.json()
}

/** What npm has for every package of the scope and the reserved name, by name. */
async function readPackages() {
  const names = [...Object.keys(await readNpm('-/org/authward/package')), 'authward']
  const found = await Promise.all(names.map((name) => readNpm(encodeURIComponent(name))))
  return new Map(names.map((name, index) => [name, found[index]]))
}

const shown = (args) => `npm ${args.map((arg) => (arg.includes(' ') ? `"${arg}"` : arg)).join(' ')}`

function runNpm(args) {
  process.stdout.write(`\n${shown(args)}\n`)
  const spec = npmSpawnSpec(args, process.cwd())
  return spawnSync(spec.command, spec.args, { cwd: spec.cwd, stdio: 'inherit' }).status === 0
}

async function main() {
  const packages = await readPackages()
  const commands = retireCommands(collectBootstrapManifests(), (name) => packages.get(name))
  process.stdout.write(`${commands.length} commands left. npm may ask you to approve each one.\n`)
  if (!process.argv.includes('--run')) {
    for (const args of commands) process.stdout.write(`${shown(args)}\n`)
    return
  }
  const done = runUntilFailure(commands, runNpm)
  process.stdout.write(`\n${done} of ${commands.length} done.\n`)
  if (done === commands.length) return
  process.stderr.write('Stopped at the command above. Run this again to go on from there.\n')
  process.exitCode = 1
}

const isEntry =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isEntry) await main()
