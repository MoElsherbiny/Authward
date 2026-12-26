/**
 * The 250-line rule: no source file may exceed this many lines.
 * Small files keep each module focused on one concern and easy to review.
 */
export const MAX_LINES = 250

/** File extensions the rule applies to. */
export const CHECKED_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
  '.astro',
  '.css',
]

/** Paths the rule skips: dependencies, generated output and lockfiles. */
const IGNORED_PREFIXES = ['node_modules/']
const IGNORED_SEGMENTS = [
  '/dist/',
  '/coverage/',
  '/node_modules/',
  '/.turbo/',
  '/test/generated/',
  '/test/fixtures/generated/',
  '/src/generated/',
]

/**
 * Decides whether a repository path is source code the rule covers.
 * @param {string} path a path relative to the repository root, with forward slashes
 * @returns {boolean} true when the file must stay within MAX_LINES
 */
export function isChecked(path) {
  if (IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix))) return false
  if (IGNORED_SEGMENTS.some((segment) => `/${path}`.includes(segment))) return false
  return CHECKED_EXTENSIONS.some((extension) => path.endsWith(extension))
}

/**
 * Counts lines the way editors show them: a trailing newline does not add a line.
 * @param {string} text file contents
 * @returns {number} the number of lines
 */
export function countLines(text) {
  if (text.length === 0) return 0
  const lines = text.split(/\r?\n/)
  return lines.at(-1) === '' ? lines.length - 1 : lines.length
}

/**
 * Finds every checked file that is longer than the limit.
 * @param {readonly string[]} paths repository-relative paths
 * @param {(path: string) => string} readFile reads a file's text
 * @param {number} [max] the line limit, MAX_LINES by default
 * @returns {{ path: string, lines: number }[]} the files over the limit, longest first
 */
export function findOversizedFiles(paths, readFile, max = MAX_LINES) {
  return paths
    .filter(isChecked)
    .map((path) => ({ path, lines: countLines(readFile(path)) }))
    .filter((file) => file.lines > max)
    .sort((a, b) => b.lines - a.lines)
}
