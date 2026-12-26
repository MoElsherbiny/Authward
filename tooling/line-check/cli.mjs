#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findOversizedFiles, MAX_LINES } from './index.mjs'

const SKIP = new Set([
  'node_modules',
  'dist',
  '.git',
  '.turbo',
  'coverage',
  'reports',
  '.next',
  'out',
])

const SKIP_DIRS = ['/test/generated', '/test/fixtures/generated', '/src/generated']

function shouldSkipDir(name, rel) {
  if (SKIP_DIRS.some((suffix) => `/${rel}`.endsWith(suffix))) return true
  return name.startsWith('.') && rel.includes('/test/app/')
}

function walkFiles(dir, prefix = '') {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (!shouldSkipDir(entry.name, rel)) found.push(...walkFiles(join(dir, entry.name), rel))
    } else if (entry.isFile()) {
      found.push(rel)
    }
  }
  return found
}

function listFiles() {
  if (existsSync('.git')) {
    const output = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { encoding: 'utf8' },
    )
    return [...new Set(output.split('\0').filter(Boolean))].filter((path) => existsSync(path))
  }
  return walkFiles('.')
}

// Tracked and new (not ignored) files, so the check also covers work not yet committed.
const paths = listFiles()
const oversized = findOversizedFiles(paths, (path) => readFileSync(path, 'utf8'))

if (oversized.length > 0) {
  console.error(`These files are longer than ${MAX_LINES} lines. Split them by concern:`)
  for (const file of oversized) console.error(`  ${file.path}: ${file.lines} lines`)
  process.exit(1)
}
console.log(`Line check passed: every source file has ${MAX_LINES} lines or fewer.`)
