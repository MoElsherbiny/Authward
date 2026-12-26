// Checks on a package as it would land in someone's node_modules: its manifest and the
// file list of the tarball `pnpm pack` makes. No file system access, so the tests stay fast.

/** The condition Node.js loads an ESM export through. `require()` matches only `default`. */
export function loadCondition(conditions) {
  return conditions.includes('import') ? 'import' : 'default'
}

/** Every export condition with its target, in order, skipping `./package.json`. */
export function exportEntries(manifest) {
  const entries = []
  for (const [subpath, value] of Object.entries(manifest.exports ?? {})) {
    if (subpath === './package.json') continue
    if (typeof value === 'string') entries.push({ subpath, condition: 'default', target: value })
    else
      for (const [condition, target] of Object.entries(value))
        entries.push({ subpath, condition, target })
  }
  return entries
}

/** What would make the package awkward or broken to install, as readable lines. */
export function manifestProblems(manifest) {
  return [...fieldProblems(manifest), ...exportProblems(manifest), ...workspaceLeftovers(manifest)]
}

function fieldProblems(manifest) {
  const hasCssExport = Object.entries(manifest.exports ?? {}).some(
    ([key, value]) => key.endsWith('.css') || (typeof value === 'string' && value.endsWith('.css')),
  )
  const checks = [
    [manifest.type === 'module', 'set "type": "module" (the packages are ESM only, see ADR 0003)'],
    [manifest.sideEffects !== undefined, 'say whether it has side effects with "sideEffects"'],
    [
      !(hasCssExport && manifest.sideEffects === false),
      'do not set "sideEffects": false when exporting CSS files',
    ],
    [manifest.license === 'MIT', 'set "license": "MIT"'],
    [Boolean(manifest.engines?.node), 'set the supported Node.js versions in "engines.node"'],
    [Boolean(manifest.repository?.directory), 'set "repository.directory"'],
    [Array.isArray(manifest.files) && manifest.files.length > 0, 'list what ships in "files"'],
    [manifest.exports?.['./package.json'] !== undefined, 'export "./package.json"'],
  ]
  return checks.filter(([ok]) => !ok).map(([, text]) => text)
}

function exportProblems(manifest) {
  const problems = []
  for (const [subpath, value] of Object.entries(manifest.exports ?? {})) {
    if (subpath === './package.json' || typeof value === 'string') continue
    const conditions = Object.keys(value)
    if (conditions[0] !== 'types') problems.push(`put "types" first in the "${subpath}" export`)
    if (!conditions.includes('default'))
      problems.push(`give the "${subpath}" export a "default" target, or require() can't load it`)
    if (conditions.includes('require'))
      problems.push(`drop "require" from "${subpath}": the packages are ESM only`)
  }
  return problems
}

function workspaceLeftovers(manifest) {
  const problems = []
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'])
    for (const [name, range] of Object.entries(manifest[field] ?? {}))
      if (String(range).startsWith('workspace:'))
        problems.push(`${field}.${name} still says "${range}" after packing`)
  return problems
}

/** Export targets that the tarball does not contain. `files` are paths inside `package/`. */
export function missingTargets(manifest, files) {
  const shipped = new Set(files.map((file) => file.replace(/^package\//, '')))
  return exportEntries(manifest)
    .map((entry) => entry.target.replace(/^\.\//, ''))
    .filter((target, index, all) => all.indexOf(target) === index && !shipped.has(target))
}

/** Files that should never be published: secrets, tests, local settings. */
export function unwantedFiles(files) {
  const unwanted = [
    /\.env(\.|$)/,
    /\.pem$/,
    /\.test(?:-d)?\.[cm]?[jt]sx?$/,
    /(^|\/)\.npmrc$/,
    /tsbuildinfo$/,
  ]
  return files.filter((file) => unwanted.some((pattern) => pattern.test(file)))
}

/** Required files every published tarball must include. */
export function missingRequiredFiles(files, { hasSkill = false } = {}) {
  const shipped = new Set(files.map((file) => file.replace(/^package\//, '')))
  const missing = []
  if (!shipped.has('LICENSE')) missing.push('missing LICENSE in tarball')
  if (!shipped.has('README.md')) missing.push('missing README.md in tarball')
  if (hasSkill && !shipped.has('skill/SKILL.md')) missing.push('missing skill/SKILL.md in tarball')
  return missing
}

const withoutCode = (text) =>
  text.replace(/^( *)(`{3,}|~{3,})[\s\S]*?^\1\2/gm, '').replace(/`[^`\n]*`/g, '')

const RELATIVE_LINK = /\]\((?!https?:\/\/|#|mailto:)[^)]+\)/g
const UNSCOPED_CLI = /\bnpx\s+authward\b/
const DEV_CORE =
  /(?:pnpm add|npm (?:install|i))[^&\n;|]*(?:(?:-D|--save-dev)(?:\s[^&\n;|]*)?@authward\/core(?![\w-])|@authward\/core(?![\w-])[^&\n;|]*(?:-D|--save-dev)(?:\s|$))/

/** Problems in a packaged README that break or mislead npm/JSR readers. */
export function readmeProblems(markdown, { isPublic = true } = {}) {
  const problems = []
  const relative = [...withoutCode(markdown).matchAll(RELATIVE_LINK)]
  if (relative.length > 0) {
    problems.push(`README.md contains ${relative.length} relative link(s) that break on npm/JSR`)
  }
  if (UNSCOPED_CLI.test(markdown)) {
    problems.push('README.md uses unscoped "npx authward"; use "npx @authward/cli"')
  }
  if (DEV_CORE.test(markdown)) {
    problems.push('README.md installs @authward/core as a devDependency (-D)')
  }
  if (isPublic && /not on npm yet/i.test(markdown)) {
    problems.push('README.md still says "not on npm yet" on a public package')
  }
  if (isPublic && /^>\s*Status:/m.test(markdown)) {
    problems.push('README.md still has a pre-release "> Status:" banner on a public package')
  }
  return problems
}

/** CLI bin files must start with a POSIX LF node shebang. */
export function binProblems(source, target) {
  if (!source.startsWith('#!/usr/bin/env node\n')) {
    return [`bin target ${target} must start with "#!/usr/bin/env node" using LF line endings`]
  }
  return []
}

/** Type declarations must be non-empty and declare at least one export. */
export function dtsProblems(source, target) {
  if (!/\bexport\b/.test(source)) {
    return [`declaration ${target} has no exports`]
  }
  return []
}

/** Built entry files that must preserve a top-level `"use client"` directive for React RSC. */
export const CLIENT_DIRECTIVE_ENTRIES = {
  '@authward/react-ui': ['./dist/index.js'],
  '@authward/client': ['./dist/react.js'],
  '@authward/expo': ['./dist/react.js'],
  '@authward/desktop': ['./dist/react.js'],
}

/** React client entry bundles must start with `'use client'` or `"use client"` on line 1. */
export function clientDirectiveProblems(source, target) {
  const stripped = source.replace(/^\uFEFF/, '')
  if (!/^['"]use client['"];?(?:\r?\n|$)/.test(stripped)) {
    return [`client entry ${target} must start with a "use client" directive on line 1`]
  }
  return []
}
