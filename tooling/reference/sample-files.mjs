// Turns Markdown samples into TypeScript files that can be compiled: each one gets the imports
// and the `database` it leaves out. Nothing is written to disk.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { authwardImports, missingNames, optionEdits, topLevelNames } from './sample-names.mjs'
import { parse } from './source.mjs'

/** The JSX runtime by the package a sample is about. React is the default. */
const JSX_SOURCES = { 'solid-ui': 'solid-js', 'solid-start': 'solid-js', qwik: '@builder.io/qwik' }

/** Declared in `samples/globals.ts`, so never taken from a package export of the same name. */
const GLOBALS = new Set(['auth', 'authClient', 'request', 'email', 'password', 'code', 'userId'])

/** Which entry points export each name, from the generated reference. */
function exportIndex(root) {
  const { api } = JSON.parse(readFileSync(join(root, 'docs/reference/reference.json'), 'utf8'))
  const index = new Map()
  for (const { importPath, exports } of api) {
    for (const { name, kind } of exports) {
      const typeOnly = kind === 'interface' || kind === 'type'
      index.set(name, [...(index.get(name) ?? []), { importPath, typeOnly }])
    }
  }
  return index
}

function shortName(path) {
  return path.split('/')[1]
}

/** The packages a sample is about, and those plus the ones its page is about, nearest first. */
function nearby(block, page) {
  const own = /^packages\/([^/]+)\//.exec(block.file)?.[1]
  const about = [...[...block.imports.values()].map(shortName), ...(own ? [own] : [])]
  const fromPage = page.flatMap((other) => [...other.imports.values()].map(shortName))
  return { about, near: [...new Set([...about, ...fromPage.reverse(), 'react-ui'])] }
}

function prepare(root, block) {
  const name = `${root}/.samples/${block.file}/${block.line}.${block.tsx ? 'tsx' : 'ts'}`
  const source = parse(name, block.code)
  return {
    ...block,
    name,
    declares: topLevelNames(source),
    imports: authwardImports(source),
    missing: missingNames(source),
    edits: optionEdits(source),
  }
}

/**
 * The last sample above that declares `name`. A page's own `auth` shows only a few options, so it
 * counts just in a plugin guide, where the page's endpoints are the point.
 */
function declaredAbove(name, before) {
  const isPluginGuide = before.some((other) => other.code.includes('createEndpoint('))
  if (name === 'auth' && !isPluginGuide) return undefined
  return before.findLast((other) => other.declares.all.includes(name))
}

function moduleOf(block) {
  return block.name.replace(/\.tsx?$/, '')
}

/** The entry point a sample means by a name it doesn't import. */
function entryFor({ name, asValue }, before, near, index) {
  const known = before.findLast((other) => other.imports.has(name))?.imports.get(name)
  if (known) return known
  if (GLOBALS.has(name)) return undefined
  const paths = (index.get(name) ?? [])
    .filter((entry) => !(asValue && entry.typeOnly))
    .map((entry) => entry.importPath)
  return near.flatMap((short) => paths.filter((path) => shortName(path) === short))[0] ?? paths[0]
}

function extraImports(block, before, near, index) {
  return block.missing.flatMap((missing) => {
    const above = declaredAbove(missing.name, before)
    // The browser has a global `name`, but a sample means the name of a person.
    if (!above && missing.name === 'name') return ['declare const name: string']
    const path = above ? moduleOf(above) : entryFor(missing, before, near, index)
    return path ? [`import { ${missing.name} } from '${path}'`] : []
  })
}

function withEdits(block) {
  return block.edits.reduce(
    (code, { at, text }) => code.slice(0, at) + text + code.slice(at),
    block.code,
  )
}

/** The sample as a module. Nothing added starts a new line before the end, so lines still match. */
function moduleText(block, before, { about, near }, index) {
  const jsx = about.map((short) => JSX_SOURCES[short]).find(Boolean)
  const pragma = block.tsx && jsx ? `/** @jsxImportSource ${jsx} */ ` : ''
  const exports = block.declares.local.map((name) => `export { ${name} }`)
  const imports = extraImports(block, before, near, index)
  return [`${pragma}${withEdits(block)}`, ...imports, ...exports].join('\n')
}

/**
 * The virtual files of a set of samples, by absolute path. `auth` and `client` are the files its
 * `./auth` and `./auth-client` stand for.
 * @param {string} root
 * @param {ReturnType<typeof import('./sample-blocks.mjs').sampleBlocks>} blocks
 */
export function sampleFiles(root, blocks) {
  const index = exportIndex(root)
  const pages = Map.groupBy(
    blocks.map((block) => prepare(root, block)),
    (block) => block.file,
  )
  const files = new Map()
  for (const page of pages.values()) {
    for (const [at, block] of page.entries()) {
      const packages = nearby(block, page)
      const before = page.slice(0, at)
      const text = moduleText(block, before, packages, index)
      const auth = declaredAbove('auth', before)?.name
      const isNative = packages.about.some((short) => short === 'expo' || short === 'native-ui')
      const client = isNative ? 'expo-client.ts' : 'auth-client.ts'
      files.set(block.name, { block, near: packages.near, auth, client, text })
    }
  }
  return files
}
