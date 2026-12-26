// Lays unpacked packages out the way pnpm does by default. Each package really lives at
// `<root>/store/<name>/node_modules/<name>`, with links beside it to what its manifest
// declares, and an app gets links to what it installs. Node.js and TypeScript resolve from
// the real path, so an import a package doesn't declare fails here as it would for a user.
import { existsSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const LINK_TYPE = process.platform === 'win32' ? 'junction' : 'dir'

const storeEntry = (root, name) => join(root, 'store', name.replace('/', '+'))

/** Where a package's own files live. */
export function storeDir(root, name) {
  return join(storeEntry(root, name), 'node_modules', name)
}

/** Makes `name` importable from the code in `dir`. */
export function linkInto(dir, name, target) {
  const link = join(dir, 'node_modules', name)
  if (existsSync(link)) return
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(realpathSync(target), link, LINK_TYPE)
}

/** The folder `name` is installed in for code in `from`, found the way Node.js looks. */
export function findInstalled(name, from) {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const found = join(dir, 'node_modules', name)
    if (existsSync(join(found, 'package.json'))) return realpathSync(found)
    if (dirname(dir) === dir) return undefined
  }
}

/**
 * Links a package in the store to what it declares: other unpacked packages from the store,
 * the rest from `workspaceDir`, its source folder. Returns what is declared but not there.
 */
export function linkDeclared(root, manifest, workspaceDir) {
  const problems = []
  const declared = {
    ...manifest.peerDependencies,
    ...manifest.dependencies,
    ...manifest.optionalDependencies,
  }
  for (const name of Object.keys(declared)) {
    const unpacked = storeDir(root, name)
    const target = existsSync(unpacked) ? unpacked : findInstalled(name, workspaceDir)
    if (target) linkInto(storeEntry(root, manifest.name), name, target)
    else if (!manifest.peerDependenciesMeta?.[name]?.optional)
      problems.push(`declares ${name}, which the workspace has not installed`)
  }
  return problems
}

/** Every `@authward/*` package that one of these source texts imports, without subpaths. */
export function authwardImports(texts) {
  const names = texts.flatMap((text) =>
    [...text.matchAll(/(?:from|import)\s*\(?\s*['"](@authward\/[\w-]+)/g)].map((match) => match[1]),
  )
  return [...new Set(names)].sort()
}

/** The `@authward/*` packages `init` said it installs, from its printed plan. */
export function plannedPackages(output) {
  const lines = output.split(/\r?\n/).filter((line) => /^\s+(Dev install|Install)\s/.test(line))
  return [...lines.join(' ').matchAll(/(@authward\/[\w-]+)@/g)].map((match) => match[1])
}
