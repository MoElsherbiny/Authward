// Resolves the imports of a Markdown sample: `@authward/*` to the built packages, other packages
// from a workspace package that depends on them, and app files such as `./auth` to `samples/`.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ts } from './source.mjs'

/** Imports of the reader's own files: relative paths and the frameworks' aliases. */
export const APP_FILE = /^(\.{1,2}\/|@\/|~~?\/|#|\$)/
const APP_AUTH = /(^|\/)auth(\.server)?$/
const APP_CLIENT = /(^|\/)auth-client$/

function manifests(root) {
  const dirs = ['packages', 'examples', 'tooling'].flatMap((group) => {
    const parent = join(root, group)
    if (!existsSync(parent)) return []
    return readdirSync(parent)
      .sort()
      .map((name) => join(parent, name))
  })
  return dirs
    .filter((dir) => existsSync(join(dir, 'package.json')))
    .map((dir) => ({ dir, pkg: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) }))
}

/** Which workspace folders declare each package, so the answer doesn't depend on hoisting. */
function declaredBy(root) {
  const owners = new Map()
  for (const { dir, pkg } of manifests(root)) {
    const names = Object.keys({
      ...pkg.dependencies,
      ...pkg.devDependencies,
      ...pkg.peerDependencies,
      ...pkg.optionalDependencies,
    })
    for (const name of names) owners.set(name, [...(owners.get(name) ?? []), dir])
  }
  return owners
}

function packageName(specifier) {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

/** Folders to resolve `name` from: the sample's own packages first, then any that declares it. */
function candidates(root, owners, name, near) {
  if (name.startsWith('@authward/')) return [join(root, 'packages', name.split('/')[1])]
  const declaring = [...(owners.get(name) ?? []), ...(owners.get(`@types/${name}`) ?? [])]
  const preferred = near.map((short) => join(root, 'packages', short))
  return [
    ...preferred.filter((dir) => declaring.includes(dir)),
    ...declaring.filter((dir) => !preferred.includes(dir)),
  ]
}

/**
 * Makes `resolve(specifier, { near, auth, client })`. `near` lists the packages a sample is about.
 * `auth`, a sample above it, and `client`, a file in `samples/`, say what its own files hold.
 * @param {string} root
 * @param {import('typescript').CompilerOptions} options
 */
export function sampleResolver(root, options) {
  const owners = declaredBy(root)
  const cache = ts.createModuleResolutionCache(root, (name) => name, options)
  const appFile = (name) => ({
    resolvedFileName: join(root, 'tooling/reference/samples', name).replaceAll('\\', '/'),
    extension: ts.Extension.Ts,
  })
  const ownFile = (specifier, { auth, client }) => {
    if (APP_CLIENT.test(specifier)) return appFile(client)
    if (!APP_AUTH.test(specifier)) return undefined
    return auth ? { resolvedFileName: auth, extension: ts.Extension.Ts } : appFile('auth.ts')
  }
  return (specifier, sample) => {
    if (APP_FILE.test(specifier)) return ownFile(specifier, sample)
    const bare = specifier.replace(/^(npm|jsr):/, '')
    for (const dir of candidates(root, owners, packageName(bare), sample.near)) {
      const from = join(dir, 'sample.ts').replaceAll('\\', '/')
      const found = ts.resolveModuleName(bare, from, options, ts.sys, cache).resolvedModule
      // Plain JavaScript means this folder doesn't have the `@types` package; another one may.
      if (found && !/^\.[cm]?jsx?$/.test(found.extension)) return found
    }
    return undefined
  }
}
