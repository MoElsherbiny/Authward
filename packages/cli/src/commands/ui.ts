import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { detectProject } from '../init/detect'
import { installArgs, withVersions } from '../init/plan'
import { assertSafePath } from '../init/safe-write'
import { CliError, type CliFlags, type CliIo } from '../io'
import { isPlainVersion } from '../version'
import {
  collectFiles,
  findUiSource,
  hasPackage,
  isInside,
  listScreens,
  withHeader,
} from './ui-files'

const DEFAULT_DIR = 'components/authward'

function targetDir(flags: CliFlags, io: CliIo): string {
  const dir = resolve(io.cwd, flags.dir ?? DEFAULT_DIR)
  if (!isInside(io.cwd, dir)) {
    throw new CliError('Use a --dir inside your project.')
  }
  return dir
}

function writeOne(cwd: string, path: string, text: string, overwrite: boolean): 'written' | 'kept' {
  assertSafePath(cwd, path)
  mkdirSync(dirname(path), { recursive: true })
  try {
    // "wx" refuses to replace a file that appeared since the check, so nothing is lost.
    writeFileSync(path, text, { flag: overwrite ? 'w' : 'wx' })
    return 'written'
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return 'kept'
    throw error
  }
}

/**
 * `authward ui add <screens>` copies the React screens' source into your project, so you
 * own the markup. `authward ui list` prints the screens you can copy.
 */
export async function uiCommand(
  args: readonly string[],
  flags: CliFlags,
  io: CliIo,
): Promise<number> {
  const [action, ...names] = args
  const { src, version } = findUiSource(io.cwd)
  if (action === 'list') {
    io.out(`Screens you can copy: ${listScreens(src).join(', ')}.`)
    return 0
  }
  if (action !== 'add' || names.length === 0) {
    throw new CliError('Use `authward ui add <screen...>`, such as `authward ui add sign-in`.')
  }
  const files = collectFiles(src, names)
  const dir = targetDir(flags, io)
  const shown = relative(io.cwd, dir).replace(/\\/g, '/') || '.'
  if (!flags.yes && !(await io.confirm(`Copy ${files.length} files into ${shown}?`))) {
    io.out('Nothing was copied.')
    return 1
  }
  const kept: string[] = []
  for (const file of files) {
    const path = join(dir, file.path)
    if (!isInside(dir, path)) throw new CliError(`Refused to write outside ${shown}.`)
    if (
      writeOne(io.cwd, path, withHeader(file.text, version), flags.overwrite === true) === 'kept'
    ) {
      kept.push(file.path)
    }
  }
  io.out(`Copied ${files.length - kept.length} files into ${shown}.`)
  if (kept.length > 0) {
    io.out(`Kept your own ${kept.join(', ')}. Add --overwrite to replace them.`)
  }
  if (!hasPackage(io.cwd, '@authward/ui-core')) {
    const { manager } = detectProject(io.cwd)
    const spec = isPlainVersion(version)
      ? withVersions(['@authward/ui-core'], version)
      : ['@authward/ui-core']
    const command = installArgs(manager, spec, false)
    io.out(`The screens import @authward/ui-core. Install it: ${manager} ${command.join(' ')}`)
  }
  return 0
}
