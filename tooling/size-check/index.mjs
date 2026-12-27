import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { gzipSync } from 'node:zlib'

// Static `from './x.js'`, bare `import './x.js'` and dynamic `import('./x.js')`. Built
// chunks always name the `.js` file (or a `.svelte` component), which also skips `'./auth'` in a doc comment.
const RELATIVE_IMPORT =
  /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"])(\.{1,2}\/[^'"]+\.(?:m?js|svelte))\1/g

const toPosix = (file) => file.replaceAll('\\', '/')

/** The relative files a module imports, as paths next to it. */
export function relativeImports(source, file) {
  const found = []
  for (const match of source.matchAll(RELATIVE_IMPORT)) {
    found.push(posix.normalize(posix.join(posix.dirname(toPosix(file)), match[2])))
  }
  return found
}

/**
 * Every file an entry pulls in from its own package, the entry first. Bare imports
 * (react, @authward/core) are left out: the app already pays for those once.
 */
export function moduleGraph(entry, read = (path) => readFileSync(path, 'utf8')) {
  const seen = new Set()
  const queue = [posix.normalize(toPosix(entry))]
  while (queue.length > 0) {
    const file = queue.shift()
    if (seen.has(file)) continue
    seen.add(file)
    for (const next of relativeImports(read(file), file)) queue.push(next)
  }
  return [...seen]
}

/** The gzip size in bytes of an entry and everything it pulls in from its package. */
export function gzipSize(entry, read = (path) => readFileSync(path, 'utf8')) {
  const source = moduleGraph(entry, read)
    .map((file) => read(file))
    .join('\n')
  return gzipSync(source, { level: 9 }).length
}

/** The built JavaScript file behind one export of a package, or undefined. */
export function exportFile(packageDir, subpath) {
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
  const target = manifest.exports?.[subpath]
  const file = typeof target === 'string' ? target : (target?.import ?? target?.default)
  if (typeof file !== 'string' || !/\.m?js$/.test(file)) return undefined
  const path = join(packageDir, file)
  return existsSync(path) ? path : undefined
}

/** Compares measured sizes with budgets: one line per entry that is over or missing. */
export function overBudget(measured, budgets) {
  const problems = []
  for (const [name, budget] of Object.entries(budgets)) {
    const size = measured[name]
    if (size === undefined) problems.push(`${name}: not built, run pnpm build first`)
    else if (size > budget) problems.push(`${name}: ${size} B gzip, budget ${budget} B`)
  }
  return problems
}
