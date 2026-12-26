#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { listMarkdownFiles } from './files.mjs'
import { brokenLinks, hygieneProblems, orphanDocs } from './index.mjs'

const paths = listMarkdownFiles()
const files = new Map(paths.map((path) => [path, readFileSync(path, 'utf8')]))
const broken = brokenLinks(files, existsSync)
const hygiene = hygieneProblems(files)
const orphans = orphanDocs(files)

if (broken.length > 0) {
  console.error('These links lead nowhere:')
  for (const { file, line, link, reason } of broken) {
    console.error(`  ${file}:${line} ${link} (${reason})`)
  }
}
if (hygiene.length > 0) {
  console.error('These public docs have hygiene issues:')
  for (const { file, line, match, reason } of hygiene) {
    console.error(`  ${file}:${line} ${match} (${reason})`)
  }
}
if (orphans.length > 0) {
  console.error('These docs pages are not reachable from docs/README.md:')
  for (const path of orphans) console.error(`  ${path}`)
}
if (broken.length > 0 || hygiene.length > 0 || orphans.length > 0) process.exit(1)
console.log(
  `Link check passed: every link, hygiene rule, and docs page in ${files.size} Markdown files is clean.`,
)
