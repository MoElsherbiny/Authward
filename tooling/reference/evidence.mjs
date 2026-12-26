import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Checks the evidence in docs/security/asvs.md: every file it names must exist, and every
// identifier in backticks must still be somewhere in the repository's source. A row that
// says "Pass" because of code that was renamed or removed then fails `pnpm check`.

const CODE = /`([^`\n]+)`/g
const PATH = /^(?:packages|docs|tooling|examples|\.github|\.circleci)\/[\w@./*-]+$/
const IDENTIFIER = /^(?:[A-Za-z_$][\w$]*\.)*([A-Za-z_$][\w$]*[A-Z_][\w$]*)(?:\(\))?$/
const SOURCE_FILE = /\.(?:[mc]?[jt]sx?|vue|svelte|json|yml)$/
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.turbo',
  'coverage',
  'reports',
  '.next',
  'out',
])

function walkSources(dir, base) {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const rel = `${base}/${entry.name}`
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...walkSources(full, rel))
    else if (SOURCE_FILE.test(entry.name)) found.push(rel)
  }
  return found
}

/** Lists source and manifest files via git when available, otherwise walks the filesystem. */
export function listSourceFiles(root, dirs = ['packages', 'tooling', 'examples', '.github']) {
  if (existsSync(join(root, '.git'))) {
    try {
      const output = execFileSync('git', ['ls-files', ...dirs], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      return [...new Set(output.split(/\r?\n/).filter(Boolean))].filter(
        (file) => SOURCE_FILE.test(file) && existsSync(join(root, file)),
      )
    } catch {
      // Fall through to filesystem walk when git is unavailable or fails.
    }
  }
  const found = []
  for (const dir of dirs) {
    const full = join(root, dir)
    if (existsSync(full)) found.push(...walkSources(full, dir))
  }
  return found.sort()
}

/** What is wrong with one piece of evidence, or `undefined`. */
function problemWith(code, { exists, source }) {
  if (PATH.test(code)) return code.includes('*') || exists(code) ? undefined : `no file ${code}`
  const name = IDENTIFIER.exec(code)?.[1]
  return name && !source.includes(name) ? `nothing is called ${code}` : undefined
}

/**
 * @param {string} text The worksheet.
 * @param {{ exists: (path: string) => boolean, source: string }} repo
 * @returns {string[]} One line for each piece of evidence that is gone.
 */
export function evidenceProblems(text, repo) {
  const problems = new Set()
  for (const line of text.split('\n')) {
    const row = /^\|\s*(V[\d.]+)/.exec(line)?.[1]
    // Only our own evidence, not the requirement's wording in the third column.
    const evidence = row
      ? line
          .split(/(?<!\\)\|/)
          .slice(4)
          .join('|')
      : line
    for (const [, code] of evidence.matchAll(CODE)) {
      const problem = problemWith(code, repo)
      if (problem) problems.add(row ? `${row}: ${problem}` : problem)
    }
  }
  return [...problems]
}
