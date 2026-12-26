import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isInside } from '../commands/ui-files'
import { CliError } from '../io'
import type { Agent } from './options'
import { assertSafePath } from './safe-write'

/** The most a skill file may weigh. Skills are short guides, so anything bigger is wrong. */
const MAX_BYTES = 256 * 1024
const FILE = /^[a-z0-9][a-z0-9-]{0,60}\.md$/
const PACKAGE = /^@authward\/([a-z0-9][a-z0-9-]{0,40})$/

/** The folders each AI coding tool reads skills from. */
export function skillRoots(agent: Agent): string[] {
  if (agent === 'claude') return ['.claude/skills']
  if (agent === 'agents') return ['.agents/skills']
  return ['.claude/skills', '.agents/skills']
}

/** What adding skills did: the skills written, kept and missing. */
export interface SkillReport {
  readonly added: readonly string[]
  readonly kept: readonly string[]
  readonly missing: readonly string[]
}

function isLinkPath(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}

function isFile(path: string): boolean {
  try {
    const stat = lstatSync(path)
    return stat.isFile() && stat.size <= MAX_BYTES
  } catch {
    return false
  }
}

/** The folder of an installed package, looking up from `cwd` like Node does. */
export function findPackage(cwd: string, name: string): string | undefined {
  let dir = resolve(cwd)
  for (;;) {
    const pkg = join(dir, 'node_modules', name)
    if (existsSync(join(pkg, 'package.json'))) return pkg
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/** One file of a package's skill, by its path inside the skill folder. */
export interface SkillFile {
  readonly path: string
  readonly text: string
}

/**
 * Reads a package's `skill` folder: SKILL.md and markdown files in `references`. Links,
 * other file types and oversized files are skipped, and SKILL.md must name the skill
 * after its package, so a package can't add a skill under another name.
 */
export function readSkill(pkg: string, skillName: string): SkillFile[] | undefined {
  const dir = join(pkg, 'skill')
  const main = join(dir, 'SKILL.md')
  if (!isFile(main)) return undefined
  const text = readFileSync(main, 'utf8')
  const name = /^---\r?\n(?:.*\r?\n)*?name:\s*([a-z0-9-]+)\s*\r?\n/.exec(text)?.[1]
  if (name !== skillName) return undefined
  const files: SkillFile[] = [{ path: 'SKILL.md', text }]
  const refs = join(dir, 'references')
  if (existsSync(refs) && lstatSync(refs).isDirectory()) {
    for (const file of readdirSync(refs).sort()) {
      const path = join(refs, file)
      if (FILE.test(file) && isFile(path))
        files.push({ path: `references/${file}`, text: readFileSync(path, 'utf8') })
    }
  }
  return files
}

function writeSkill(target: string, files: readonly SkillFile[], overwrite: boolean): boolean {
  if (existsSync(join(target, 'SKILL.md')) && !overwrite) return false
  for (const file of files) {
    const path = join(target, file.path)
    if (!isInside(target, path)) throw new CliError(`Refused to write outside ${target}.`)
    if (isLinkPath(path)) throw new CliError(`${path} is a link, so it was left alone.`)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, file.text)
  }
  return true
}

/**
 * Copies the AI agent skill each installed Authward package ships into the folders your
 * AI coding tools read, such as `.claude/skills/authward-core`. Skills already there are
 * kept unless `overwrite` is set.
 */
export function addSkills(
  cwd: string,
  packages: readonly string[],
  agent: Agent,
  overwrite: boolean,
): SkillReport {
  const added: string[] = []
  const kept: string[] = []
  const missing: string[] = []
  for (const name of [...new Set(packages)].sort()) {
    const short = PACKAGE.exec(name)?.[1]
    if (!short) continue
    const skillName = `authward-${short}`
    const pkg = findPackage(cwd, name)
    const files = pkg ? readSkill(pkg, skillName) : undefined
    if (!files) {
      missing.push(name)
      continue
    }
    let wrote = false
    for (const root of skillRoots(agent)) {
      const target = join(cwd, root, skillName)
      assertSafePath(cwd, join(target, 'references'))
      if (writeSkill(target, files, overwrite)) wrote = true
    }
    ;(wrote ? added : kept).push(skillName)
  }
  return { added, kept, missing }
}

/** The Authward packages listed in the project's package.json. */
export function installedAuthwardPackages(dependencies: ReadonlySet<string>): string[] {
  return [...dependencies].filter((name) => PACKAGE.test(name)).sort()
}
