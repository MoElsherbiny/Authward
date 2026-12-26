// Checks the code samples in the docs, the READMEs and the agent skills against
// the real packages. Every `import { … } from '@authward/…'` must name an entry
// point that exists and exports those names, and every `auth.api.name(` must be a
// real endpoint. The names come from the generated reference, so a sample that
// drifts from the code fails `pnpm check`.

const FENCE = /```[a-z]*\n([\s\S]*?)```/g
// Deno samples write the same packages as `npm:@authward/…`.
const IMPORT =
  /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'](?:npm:|jsr:)?(@authward\/[^"']+)["']/g
const API_CALL = /\bauth\.api\.([A-Za-z]\w*)\s*\(/g
const DEFINED = /const\s+([A-Za-z_$][\w$]*)\s*=\s*createEndpoint\(/g
const INLINE_SUBPATH = /`@authward\/([a-z-]+)\/([a-z0-9./-]+)`/g

/** @param {string} list The text between the braces of an import. */
function importedNames(list) {
  return list
    .split(',')
    .map((part) =>
      part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)[0]
        .trim(),
    )
    .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name))
}

function indexExports(reference) {
  const map = new Map()
  if (reference.packageExports) {
    for (const [pkg, keys] of Object.entries(reference.packageExports)) map.set(pkg, new Set(keys))
    return map
  }
  for (const entry of reference.api) {
    const match = /^@authward\/([a-z-]+)(?:\/(.+))?$/.exec(entry.importPath)
    if (!match) continue
    const [, pkg, sub] = match
    const keys = map.get(pkg) ?? new Set()
    keys.add(sub ? `./${sub}` : '.')
    map.set(pkg, keys)
  }
  return map
}

/** @param {{ api: { importPath: string, exports: { name: string }[] }[], endpoints: { key?: string }[], packageExports?: Record<string, string[]> }} reference */
function indexReference(reference) {
  const exportsByPath = new Map()
  for (const entry of reference.api) {
    const names = exportsByPath.get(entry.importPath) ?? new Set()
    for (const item of entry.exports) names.add(item.name)
    exportsByPath.set(entry.importPath, names)
  }
  const apiKeys = new Set(reference.endpoints.flatMap((e) => (e.key ? [e.key] : [])))
  return { exportsByPath, apiKeys, packageExports: indexExports(reference) }
}

/**
 * Import problems in one code sample, such as an import of a name that isn't exported.
 * @param {string} code
 * @param {ReturnType<typeof indexReference>} index
 * @returns {string[]}
 */
function sampleProblems(code, index) {
  const problems = []
  for (const [, list, path] of code.matchAll(IMPORT)) {
    const names = index.exportsByPath.get(path)
    if (!names) {
      problems.push(`no entry point ${path}`)
      continue
    }
    for (const name of importedNames(list)) {
      if (!names.has(name)) problems.push(`${path} has no export ${name}`)
    }
  }
  return problems
}

/**
 * `auth.api` calls anywhere in a file, code spans included, that name no endpoint.
 * Endpoints the file defines itself with `createEndpoint` count, as in a plugin guide.
 * @param {string} text
 * @param {ReturnType<typeof indexReference>} index
 * @returns {string[]}
 */
function apiCallProblems(text, index) {
  const defined = new Set([...text.matchAll(DEFINED)].map((m) => m[1]))
  return [...text.matchAll(API_CALL)]
    .map((m) => m[1])
    .filter((name) => !index.apiKeys.has(name) && !defined.has(name))
    .map((name) => `auth.api has no ${name}`)
}

/** Inline backtick `@authward/<pkg>/<subpath>` mentions that are not declared in package.json#exports. */
function subpathProblems(text, index) {
  const problems = []
  const outside = text.replace(FENCE, '')
  for (const [, pkg, subpath] of outside.matchAll(INLINE_SUBPATH)) {
    const keys = index.packageExports.get(pkg)
    if (!keys?.has(`./${subpath}`)) problems.push(`no export @authward/${pkg}/${subpath}`)
  }
  return problems
}

/**
 * Every problem in a set of Markdown files, as `file: problem` lines, sorted.
 * @param {{ file: string, text: string }[]} files
 * @param {Parameters<typeof indexReference>[0]} reference
 * @returns {string[]}
 */
export function findSampleProblems(files, reference) {
  const index = indexReference(reference)
  const found = new Set()
  for (const { file, text } of files) {
    for (const [, code] of text.matchAll(FENCE)) {
      for (const problem of sampleProblems(code, index)) found.add(`${file}: ${problem}`)
    }
    for (const problem of apiCallProblems(text, index)) found.add(`${file}: ${problem}`)
    for (const problem of subpathProblems(text, index)) found.add(`${file}: ${problem}`)
  }
  return [...found].sort()
}
