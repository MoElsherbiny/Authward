import { lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isInside } from '../commands/ui-files'
import { CliError } from '../io'

function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}

/**
 * Refuses a path outside the project, or one where the path or any folder on the way to
 * it is a link, since a link could lead outside the project.
 */
export function assertSafePath(cwd: string, path: string): void {
  const root = resolve(cwd)
  const target = resolve(root, path)
  if (!isInside(root, target)) throw new CliError(`Refused to write outside your project: ${path}`)
  let dir = target
  while (dir !== root) {
    if (isLink(dir)) throw new CliError(`${dir} is a link, so it was left alone.`)
    const parent = dirname(dir)
    if (parent === dir) throw new CliError(`Refused to write outside your project: ${path}`)
    dir = parent
  }
}

/** Refuse invalid paths before dependencies or other files change. */
export function checkDestination(cwd: string, relativePath: string): void {
  const root = resolve(cwd)
  const target = resolve(root, relativePath)
  assertSafePath(root, target)
  let dir = target
  while (dir !== root) {
    let stat: ReturnType<typeof lstatSync>
    try {
      stat = lstatSync(dir, { throwIfNoEntry: false })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOTDIR')
        throw new CliError(`Cannot create ${relativePath}. Check the project layout.`)
      throw error
    }
    if (stat && !(dir === target ? stat.isFile() : stat.isDirectory()))
      throw new CliError(`Cannot create ${relativePath}. Check the project layout.`)
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
}

/** Writes a new file. A file that is already there is kept, so nothing of yours is lost. */
export function writeNew(cwd: string, relativePath: string, text: string): 'written' | 'kept' {
  const path = join(cwd, relativePath)
  assertSafePath(cwd, path)
  mkdirSync(dirname(path), { recursive: true })
  try {
    // "wx" fails if the file exists, even one that appeared a moment ago.
    writeFileSync(path, text, { flag: 'wx' })
    return 'written'
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return 'kept'
    throw error
  }
}

/** Record only this run's new files. Leave replacements, links and edited files alone. */
export function undoNewFile(cwd: string, relativePath: string, text: string): () => void {
  const path = resolve(cwd, relativePath)
  const created = lstatSync(path)
  return () => {
    assertSafePath(cwd, path)
    const current = lstatSync(path, { throwIfNoEntry: false })
    if (
      !current?.isFile() ||
      current.nlink !== 1 ||
      current.dev !== created.dev ||
      current.ino !== created.ino ||
      current.ctimeMs !== created.ctimeMs ||
      current.size !== created.size
    )
      return
    if (readFileSync(path, 'utf8') === text) unlinkSync(path)
  }
}
