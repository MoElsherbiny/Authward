import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/** One .gitignore line, ready to test paths relative to the file it came from. */
interface Rule {
  readonly pattern: RegExp
  readonly negated: boolean
  readonly folderOnly: boolean
}

function toRegExp(glob: string): string {
  return glob
    .replace(/[.+^${}()|\\]/g, '\\$&')
    .replace(/\[!/g, '[^')
    .replace(/\*\*\/|\/\*\*$|\*|\?/g, (token) => {
      if (token === '**/') return '(?:.*/)?'
      if (token === '/**') return '/.+'
      return token === '*' ? '[^/]*' : '[^/]'
    })
}

function parseRule(raw: string): Rule | undefined {
  const line = raw.replace(/(?<!\\)\s+$/, '')
  if (line === '' || line.startsWith('#')) return undefined
  const negated = line.startsWith('!')
  const folderOnly = line.endsWith('/')
  const body = line.slice(negated ? 1 : 0, folderOnly ? -1 : undefined)
  // A slash anywhere but at the end ties the rule to this folder. Otherwise it fits any depth.
  const anchored = body.includes('/')
  try {
    const pattern = new RegExp(
      `^${anchored ? '' : '(?:.*/)?'}${toRegExp(body.replace(/^\//, ''))}$`,
    )
    return { pattern, negated, folderOnly }
  } catch {
    // A pattern this can't read never counts as protection.
    return undefined
  }
}

/** Applies one .gitignore to a path relative to its folder. A later `!rule` undoes an earlier one. */
export function matchIgnore(gitignore: string, path: string, before = false): boolean {
  let ignored = before
  for (const raw of gitignore.split(/\r?\n/)) {
    const rule = parseRule(raw)
    if (rule && !rule.folderOnly && rule.pattern.test(path)) ignored = !rule.negated
  }
  return ignored
}

function folderIgnored(gitignore: string, folder: string): boolean {
  let ignored = false
  for (const raw of gitignore.split(/\r?\n/)) {
    const rule = parseRule(raw)
    if (rule?.pattern.test(folder)) ignored = !rule.negated
  }
  return ignored
}

/** Reads a .gitignore. Git doesn't follow a linked one, so this doesn't either. */
function readRules(folder: string): string {
  const path = join(folder, '.gitignore')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  return stat?.isFile() && stat.nlink === 1 ? readFileSync(path, 'utf8') : ''
}

/** The folders from the repository root down to `cwd`, or only `cwd` outside a repository. */
function foldersFromRoot(cwd: string): string[] {
  const folders: string[] = []
  let folder = resolve(cwd)
  for (;;) {
    folders.unshift(folder)
    if (existsSync(join(folder, '.git'))) return folders
    const parent = dirname(folder)
    if (parent === folder) return [resolve(cwd)]
    folder = parent
  }
}

/**
 * True when git ignores this file in `cwd`. It reads every .gitignore from the repository
 * root down, as git does, so an app in a monorepo is covered by the root one.
 */
export function isGitIgnored(cwd: string, file: string): boolean {
  const target = join(resolve(cwd), file)
  let ignored = false
  for (const folder of foldersFromRoot(cwd)) {
    const rules = readRules(folder)
    const path = relative(folder, target).replace(/\\/g, '/')
    const parents = path.split('/').slice(0, -1)
    // Once a parent folder is ignored, git never looks inside it.
    if (parents.some((_, index) => folderIgnored(rules, parents.slice(0, index + 1).join('/'))))
      return true
    ignored = matchIgnore(rules, path, ignored)
  }
  return ignored
}
