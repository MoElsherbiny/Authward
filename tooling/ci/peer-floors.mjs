#!/usr/bin/env node
// Runs each package's tests against the lowest version of every third-party peer it allows.
// The normal test run covers the newest versions, from the lockfile.
//
//   pnpm build
//   node tooling/ci/peer-floors.mjs                      every package with peers
//   node tooling/ci/peer-floors.mjs drizzle koa          only these
//   node tooling/ci/peer-floors.mjs --dir D:/floors koa  where to put the copy; must be new
//
// It works in a copy that it deletes afterwards, so package.json files and the lockfile here
// never change. The packages' own builds are copied too: people run a build made with the
// newest versions, whatever version they have themselves.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { COMPANIONS } from './peer-companions.mjs'
import { peerPackages } from './peers.mjs'

const root = resolve(import.meta.dirname, '../..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { dir: { type: 'string' }, keep: { type: 'boolean', default: false } },
})
const known = peerPackages(root)
const unknown = positionals.filter((name) => !known.some(({ folder }) => folder === name))
if (unknown.length > 0) {
  process.stderr.write(`No third-party peers in: ${unknown.join(', ')}.\n`)
  process.exit(1)
}
// The other kits' tests compare their markup with the React kit's, and need one React for both.
const COMPARED_WITH = 'react-ui'
const chosen = known.filter(({ folder }) => !positionals.length || positionals.includes(folder))

/** pnpm is a .cmd file on Windows, which only a shell can start. */
function pnpm(args, cwd) {
  const windows = process.platform === 'win32'
  return spawnSync(windows ? 'pnpm.cmd' : 'pnpm', args, { cwd, stdio: 'inherit', shell: windows })
}

function copyRepository(to) {
  const listed = ['ls-files', '--cached', '--others', '--exclude-standard']
  const files = execFileSync('git', listed, { cwd: root, encoding: 'utf8' })
  for (const file of files.split('\n').filter((path) => path && existsSync(join(root, path)))) {
    mkdirSync(dirname(join(to, file)), { recursive: true })
    cpSync(join(root, file), join(to, file))
  }
  const builds = execFileSync('git', ['ls-files', 'packages/*/package.json'], { cwd: root })
  for (const manifest of builds.toString().split('\n').filter(Boolean)) {
    const dist = join(dirname(manifest), 'dist')
    if (!existsSync(join(root, dist))) throw new Error(`${dist} is missing. Run pnpm build first.`)
    cpSync(join(root, dist), join(to, dist), { recursive: true })
  }
}

/**
 * Takes this workspace's own patched versions of these out of the copy. Someone who installs an
 * old peer never gets them, and the css-select 5 under TanStack Start 1.133 can't run on them.
 */
function dropOverrides(copy) {
  const path = join(copy, 'pnpm-workspace.yaml')
  let text = readFileSync(path, 'utf8')
  for (const name of ['domutils@<=4.0.2', 'css-what@<8.1.0']) {
    const line = text.split('\n').find((entry) => entry.startsWith(`  "${name}":`))
    if (!line) throw new Error(`pnpm-workspace.yaml no longer overrides ${name}. Remove it here.`)
    text = text.replace(`${line}\n`, '')
  }
  writeFileSync(path, text)
}

/** Sets a package's peers, and what has to move with them, to their lowest versions. */
function pinFloors(copy, { folder, name, peers }) {
  const path = join(copy, 'packages', folder, 'package.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  const floors = Object.fromEntries(peers.map((peer) => [peer.name, peer.floor]))
  Object.assign(manifest.devDependencies, floors, COMPANIONS[folder]?.(floors))
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`)
  process.stdout.write(`${name}: ${peers.map((peer) => `${peer.name}@${peer.floor}`).join(', ')}\n`)
}

const copy = values.dir ? resolve(values.dir) : mkdtempSync(join(tmpdir(), 'authward-floors-'))
if (values.dir) mkdirSync(copy)
const failed = []

/** Installs the floors of these packages side by side, then tests each package. */
function runPass(items) {
  if (items.length === 0) return
  for (const item of items) pinFloors(copy, item)
  // Old releases want install scripts nobody has reviewed. They stay off; only the refusal to
  // install without a decision is lifted. Each package gets its own versions of its peers.
  const install = ['install', '--no-frozen-lockfile', '--config.strict-dep-builds=false']
  const layout = ['--config.node-linker=isolated', '--config.strict-peer-dependencies=false']
  if (pnpm([...install, ...layout], copy).status !== 0) throw new Error('The install failed.')
  for (const { folder, name } of items) {
    process.stdout.write(`\n${name}\n`)
    const run = pnpm(['exec', 'vitest', 'run'], join(copy, 'packages', folder))
    if (run.status !== 0) failed.push(name)
  }
}

try {
  copyRepository(copy)
  dropOverrides(copy)
  const alone = chosen.filter(({ folder }) => folder === COMPARED_WITH)
  runPass(chosen.filter((item) => !alone.includes(item)))
  runPass(alone)
} finally {
  if (!values.keep) rmSync(copy, { recursive: true, force: true, maxRetries: 5 })
}
if (failed.length > 0) {
  process.stderr.write(`\nFailed at the lowest versions: ${failed.join(', ')}\n`)
  process.exit(1)
}
process.stdout.write(`\n${chosen.length} packages pass with the lowest versions they allow.\n`)
