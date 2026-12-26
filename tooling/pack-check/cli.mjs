#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { publint } from 'publint'
import { formatMessage } from 'publint/utils'
import { SKILLS } from '../skills/packages.mjs'
import { isolatedConsumerTypeProblems, typedEntries } from './consumer-types.mjs'
import { loadProblems } from './entries.mjs'
import {
  binProblems,
  CLIENT_DIRECTIVE_ENTRIES,
  clientDirectiveProblems,
  dtsProblems,
  exportEntries,
  manifestProblems,
  missingRequiredFiles,
  missingTargets,
  readmeProblems,
  unwantedFiles,
} from './index.mjs'
import { findInstalled, linkDeclared, linkInto, storeDir } from './layout.mjs'
import { checkSetup } from './setup-smoke.mjs'
import skips from './skip-import.json' with { type: 'json' }

// Run from the repository root after `pnpm build`: `node tooling/pack-check/cli.mjs`.
// Each package is packed as npm would publish it and unpacked into pnpm's isolated layout,
// where it reaches only what it declares. Then every export is type-checked as an app would
// see it and loaded in a fresh Node.js, and the packed CLI sets up whole apps.
// The scratch folder is outside the repository, whose own node_modules would hide a gap.
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'authward-pack-')))
const tarballs = join(root, 'tarballs')
const app = join(root, 'app')
mkdirSync(tarballs)
mkdirSync(app)
process.on('exit', () => rmSync(root, { recursive: true, force: true }))

const packages = readdirSync('packages')
  .map((name) => ({ name, dir: resolve('packages', name) }))
  .filter(({ dir }) => existsSync(join(dir, 'package.json')))
  .map(({ name, dir }) => ({
    name,
    dir,
    manifest: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')),
  }))
  .filter(({ manifest }) => manifest.exports)

// Git Bash puts GNU tar first on Windows, and it reads `D:\file` as a remote host.
const TAR =
  process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'

const problems = []
const unpacked = []
const packCommand = (dir) => {
  const args = ['pack', '--pack-destination', tarballs, '--json']
  if (process.platform === 'win32') {
    return execFileSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', 'pnpm', ...args], {
      cwd: dir,
    })
  }
  return execFileSync('pnpm', args, { cwd: dir })
}
for (const { name, dir } of packages) {
  const out = packCommand(dir)
  const tarball = JSON.parse(out.toString()).filename
  const files = execFileSync(TAR, ['-tzf', tarball])
    .toString()
    .trim()
    .split(/\r?\n/)
    .map((file) => file.trim())
    .filter(Boolean)
  const packed = JSON.parse(
    execFileSync(TAR, ['-xzOf', tarball, 'package/package.json']).toString(),
  )
  const report = (line) => problems.push(`${packed.name}: ${line}`)
  for (const line of manifestProblems(packed)) report(line)
  for (const target of missingTargets(packed, files))
    report(`exports ${target}, which is not in the tarball`)
  for (const line of missingRequiredFiles(files, { hasSkill: name in SKILLS })) report(line)
  for (const file of unwantedFiles(files)) report(`ships ${file}, which should stay out`)
  const into = storeDir(root, packed.name)
  mkdirSync(into, { recursive: true })
  execFileSync(TAR, ['-xzf', tarball, '-C', into, '--strip-components=1'])
  const { messages } = await publint({ pkgDir: into, level: 'warning', pack: false })
  for (const message of messages) report(formatMessage(message, packed, { color: false }))
  const readmePath = join(into, 'README.md')
  if (existsSync(readmePath)) {
    // Every package under packages/* is publishable; enforce npm-ready READMEs even pre-launch.
    for (const line of readmeProblems(readFileSync(readmePath, 'utf8'), { isPublic: true }))
      report(line)
  }
  const seenDts = new Set()
  for (const { condition, target } of exportEntries(packed)) {
    if (condition !== 'types' || !target.endsWith('.d.ts') || seenDts.has(target)) continue
    seenDts.add(target)
    const dtsPath = join(into, target)
    if (!existsSync(dtsPath)) continue
    for (const line of dtsProblems(readFileSync(dtsPath, 'utf8'), target)) report(line)
  }
  for (const binTarget of Object.values(packed.bin ?? {})) {
    const binPath = join(into, binTarget)
    if (!existsSync(binPath)) report(`bin target ${binTarget} is not in the tarball`)
    else for (const line of binProblems(readFileSync(binPath, 'utf8'), binTarget)) report(line)
  }
  for (const clientTarget of CLIENT_DIRECTIVE_ENTRIES[packed.name] ?? []) {
    const clientPath = join(into, clientTarget)
    if (!existsSync(clientPath)) report(`client entry ${clientTarget} is not in the tarball`)
    else
      for (const line of clientDirectiveProblems(readFileSync(clientPath, 'utf8'), clientTarget))
        report(line)
  }
  if (process.env.AUTHWARD_RELEASE_DIR) {
    const output = resolve(process.env.AUTHWARD_RELEASE_DIR)
    mkdirSync(output, { recursive: true })
    copyFileSync(tarball, join(output, basename(tarball)))
  }
  unpacked.push({ dir, packed, into })
}
rmSync(tarballs, { recursive: true, force: true })

for (const { dir, packed, into } of unpacked) {
  for (const line of linkDeclared(root, packed, dir)) problems.push(`${packed.name}: ${line}`)
  linkInto(app, packed.name, into)
  // An app's own `@types/*` are in reach of its dependencies in pnpm's layout too.
  for (const name of Object.keys(packed.devDependencies ?? {}))
    if (name.startsWith('@types/')) linkInto(root, name, findInstalled(name, dir))
}

const manifests = unpacked.map(({ packed }) => packed)
const typed = manifests.flatMap(typedEntries)
problems.push(...isolatedConsumerTypeProblems(app, typed))
const loaded = loadProblems(app, manifests, skips)
problems.push(...loaded.problems)

if (problems.length > 0) {
  process.stderr.write(`Packing found ${problems.length} problems:\n`)
  for (const line of problems) process.stderr.write(`  ${line}\n`)
  process.exit(1)
}
await checkSetup(root)
const skipped = Object.keys(skips).length
process.stdout.write(
  `Pack check passed: ${unpacked.length} packages pack cleanly, ${typed.length} entry points type-check under nodenext and bundler, and ${loaded.count} import from their tarballs (${skipped} need a framework compiler and are left to their own tests).\n`,
)
