#!/usr/bin/env node
// Publishes an empty placeholder of every public package, once, before the first release.
// npm can only turn on trusted publishing for a package that already exists. `--publish`
// creates the placeholders, then `--trust` lets release.yml publish each package. Without
// either it only prints what it would do. See RELEASING.md ("Bootstrapping npm
// trusted publishing for new packages").
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const VERSION = '0.0.0-bootstrap.0'
const REPOSITORY = 'MoElsherbiny/Authward'

/** Builds a cross-platform `npm` invocation without `shell: true` (safe for spaces in paths). */
export function npmSpawnSpec(args, cwd, platform = process.platform) {
  if (platform === 'win32') {
    return {
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', 'npm', ...args],
      cwd,
    }
  }
  return { command: 'npm', args, cwd }
}

/** Collects every publishable `@authward/*` manifest plus the static unscoped `authward` guard. */
export function collectBootstrapManifests(packagesDir = 'packages') {
  const manifests = readdirSync(packagesDir)
    .sort()
    .filter((dir) => existsSync(join(packagesDir, dir, 'package.json')))
    .map((dir) => JSON.parse(readFileSync(join(packagesDir, dir, 'package.json'), 'utf8')))
  const cli = manifests.find(({ name }) => name === '@authward/cli')
  if (cli) {
    // Reserve the unscoped name against typosquatting; release.yml only publishes @authward/*.
    manifests.push({
      name: 'authward',
      description: 'Reserved package name for Authward. Use @authward/cli.',
      license: cli.license,
      repository: cli.repository?.url ? { type: 'git', url: cli.repository.url } : undefined,
      reservationOnly: true,
    })
  }
  return manifests
}

/** Emits `npm trust github` commands only for `@authward/*` packages that release.yml publishes. */
export function trustCommands(manifests, repository = REPOSITORY) {
  return manifests
    .filter((manifest) => !manifest.reservationOnly && manifest.name.startsWith('@authward/'))
    .map(
      ({ name }) =>
        `npm trust github ${name} --file release.yml --repo ${repository} --env npm --allow-publish --yes`,
    )
}

function runNpm(args, cwd, inherit = false) {
  const spec = npmSpawnSpec(args, cwd)
  return spawnSync(spec.command, spec.args, {
    cwd: spec.cwd,
    stdio: inherit ? 'inherit' : 'pipe',
    encoding: 'utf8',
  })
}

/** Checks whether a package already exists on npm so bootstrapping new packages is idempotent. */
export function lookupExisting(name, run = runNpm) {
  const result = run(['view', name, 'version', '--prefer-online'], process.cwd(), false)
  if (result.status === 0) return { exists: true, version: (result.stdout ?? '').trim() }
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
  if (/\bE404\b/.test(output)) return { exists: false }
  throw new Error(`Could not check ${name} on npm (exit ${result.status}): ${output.trim()}`)
}

function publishPlaceholder({ name, description, license, repository, reservationOnly }) {
  const dir = mkdtempSync(join(tmpdir(), 'authward-bootstrap-'))
  try {
    const manifest = {
      name,
      version: VERSION,
      description,
      license,
      ...(repository ? { repository } : {}),
    }
    const readme = reservationOnly
      ? `# ${name}\n\nReserved name for Authward. Install and run the official CLI with \`npx @authward/cli\`.\n`
      : `# ${name}\n\nPlaceholder. The first release is on its way.\n`
    writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    writeFileSync(join(dir, 'README.md'), readme)
    // Publish with cwd: dir so temp paths containing spaces are never passed on a shell command line.
    const args = ['publish', '--access', 'public', '--tag', 'bootstrap', '--ignore-scripts']
    const run = runNpm(args, dir, true)
    if (run.status !== 0) process.exit(run.status ?? 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Turns on trusted publishing for every package, slowly enough for npm's rate limit. */
async function trustAll(manifests) {
  const failed = []
  for (const line of trustCommands(manifests)) {
    const args = line.split(' ').slice(1)
    if (runNpm(args, process.cwd(), true).status !== 0) failed.push(args[2])
    await sleep(2000)
  }
  if (failed.length === 0) return
  // A package that already has a trusted publisher also ends up here.
  process.stderr.write(
    `\nNot set up: ${failed.join(', ')}\nCheck each with: npm trust list <package>\n`,
  )
  process.exitCode = 1
}

async function main() {
  const publish = process.argv.includes('--publish')
  const manifests = collectBootstrapManifests()
  if (process.argv.includes('--trust')) return trustAll(manifests)
  for (const item of manifests) {
    if (!publish) {
      process.stdout.write(`Would publish ${item.name}@${VERSION}\n`)
      continue
    }
    const existing = lookupExisting(item.name)
    if (existing.exists) {
      process.stdout.write(`Skipping ${item.name}: already on npm (${existing.version})\n`)
      continue
    }
    publishPlaceholder(item)
  }
  process.stdout.write(
    '\nThen turn on trusted publishing with `node tooling/release/bootstrap.mjs --trust`, which runs:\n',
  )
  for (const line of trustCommands(manifests)) process.stdout.write(`${line}\n`)
}

const isEntry =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isEntry) await main()
