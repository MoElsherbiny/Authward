import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SKILLS } from './packages.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const DOCS = 'https://authward.buildwithsherbo.com/docs'

const RULES = `## Rules for every change

- Read the secret from AUTH_SECRET. Never write a secret, token or password into code, logs or
  error messages.
- Keep the defaults: secure cookies, CSRF origin checks, rate limits and hashed tokens are on
  for a reason. Turn one off only when the person asks, and say what it costs.
- Check the session on the server for every protected route or action. Hiding a button in the
  browser is not access control.
- Pass user input through the endpoints, which validate it. Never build SQL or queries by hand
  from it.
- Run \`npx @authward/cli generate\` (or \`migrate\` for Kysely) after adding a plugin, since plugins
  add tables.`

/** Links to other repository files don't work inside a project, so they become plain text. */
export function unlink(markdown) {
  return markdown.replace(/\[([^\]]+)\]\((?!https?:)[^)]*\)/g, '$1')
}

/** Removes npm/GitHub-only status, documentation and license sections from a skill body. */
export function stripReadmeSections(markdown) {
  const withoutStatus = markdown.replace(/^> Status:.*\r?\n\r?\n?/m, '')
  return withoutStatus
    .split(/(?=^## )/m)
    .filter((section) => !/^## (?:Documentation|License)[ \t]*(?:\r?\n|$)/.test(section))
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function readme(short) {
  const text = readFileSync(join(ROOT, 'packages', short, 'README.md'), 'utf8')
  return unlink(stripReadmeSections(text)).trim()
}

/** The files of one package's skill, by path inside its `skill` folder. */
export function buildSkill(short) {
  const { when, refs } = SKILLS[short]
  const name = `authward-${short}`
  const manifest = JSON.parse(readFileSync(join(ROOT, 'packages', short, 'package.json'), 'utf8'))
  const refList = refs.map((ref) => `- references/${ref}.md`).join('\n')
  const skill = `---
name: ${name}
description: ${JSON.stringify(`${manifest.description} ${when}`)}
---

${readme(short)}

${RULES}

## More

Full docs: ${DOCS}. The reference files next to this one hold the API pages:

${refList}
`
  const files = { 'SKILL.md': skill }
  for (const ref of refs) {
    const text = readFileSync(join(ROOT, 'docs/api', `${ref}.md`), 'utf8')
    files[`references/${ref}.md`] = unlink(text)
  }
  return files
}

function current(dir) {
  const files = {}
  if (!existsSync(dir)) return files
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files[path.slice(dir.length + 1).replaceAll('\\', '/')] = readFileSync(path, 'utf8')
  }
  return files
}

function same(a, b) {
  const keys = Object.keys(a).sort()
  return (
    JSON.stringify(keys) === JSON.stringify(Object.keys(b).sort()) &&
    keys.every((k) => a[k] === b[k])
  )
}

const isEntry =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntry) {
  const check = process.argv.includes('--check')
  const stale = []
  for (const short of Object.keys(SKILLS)) {
    const dir = join(ROOT, 'packages', short, 'skill')
    const wanted = buildSkill(short)
    if (same(wanted, current(dir))) continue
    if (check) {
      stale.push(short)
      continue
    }
    rmSync(dir, { recursive: true, force: true })
    for (const [path, text] of Object.entries(wanted)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text)
    }
  }
  if (stale.length > 0) {
    console.error(`Skills out of date: ${stale.join(', ')}. Run \`pnpm skills:sync\`.`)
    process.exitCode = 1
  }
}
