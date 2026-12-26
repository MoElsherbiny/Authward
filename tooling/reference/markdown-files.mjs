import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Recursively lists files under `dir`, skipping `node_modules` and `dist` before descending. */
function walkMarkdown(dir, base = '') {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const rel = base ? join(base, entry.name) : entry.name
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...walkMarkdown(full, rel))
    else if (entry.name.endsWith('.md') && entry.name !== 'CHANGELOG.md') found.push(rel)
  }
  return found
}

/** The Markdown files whose code samples people copy: docs, READMEs and agent skills. */
export function markdownFiles(root) {
  const paths = ['README.md']
  for (const entry of walkMarkdown(join(root, 'docs'))) paths.push(join('docs', entry))
  for (const pkg of readdirSync(join(root, 'packages'))) {
    for (const entry of walkMarkdown(join(root, 'packages', pkg))) {
      paths.push(join('packages', pkg, entry))
    }
  }
  return paths.map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }))
}
