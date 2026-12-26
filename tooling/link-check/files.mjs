import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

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

function walkMarkdown(dir, base = '') {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const rel = base ? `${base}/${entry.name}` : entry.name
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...walkMarkdown(full, rel))
    else if (entry.name.endsWith('.md')) found.push(rel)
  }
  return found
}

/** Lists Markdown files via git when inside a git worktree, otherwise walks the filesystem. */
export function listMarkdownFiles(root = process.cwd()) {
  if (existsSync(join(root, '.git'))) {
    try {
      const output = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '*.md'],
        { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )
      return [...new Set(output.split('\0').filter(Boolean))].filter((path) =>
        existsSync(join(root, path)),
      )
    } catch {
      // Fall through to filesystem walk when git is unavailable or fails.
    }
  }
  return walkMarkdown(root).sort()
}
