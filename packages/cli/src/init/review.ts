import {
  closeSync,
  existsSync,
  fstatSync,
  ftruncateSync,
  openSync,
  readFileSync,
  writeSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { CliError, type CliIo } from '../io'
import { codeOf, readPlainFile } from '../plain-file'
import type { InitFile } from './files'
import { assertSafePath } from './safe-write'

/** A hook longer than this is not one of the simple ones setup can edit. */
const MAX_HOOK_SIZE = 8192
const BACKUP_EXISTS = 'Keep or move the existing recovery copy before retrying.'

interface Edit {
  path: string
  before: string
  after: string
}

function manual(io: CliIo): void {
  io.out(
    'Keep src/hooks.server.ts. Combine your existing hook with authHandle using sequence from @sveltejs/kit/hooks. See https://authward.buildwithsherbo.com/docs/integrations/sveltekit',
  )
}

/** Only compose simple, known hook declarations. Do not echo arbitrary file contents. */
export async function reviewHook(
  io: CliIo,
  files: readonly InitFile[],
  canApprove: boolean,
): Promise<Edit | undefined> {
  const file = files.find((f) => f.path === 'src/hooks.server.ts')
  if (!file) return
  const path = resolve(io.cwd, file.path)
  assertSafePath(io.cwd, path)
  const found = readPlainFile(path, MAX_HOOK_SIZE)
  if (found.kind === 'missing') return
  if (found.kind === 'unsafe') {
    manual(io)
    return
  }
  const before = found.text
  if (
    before === file.text ||
    (before.includes("from '@authward/sveltekit'") &&
      before.includes('authHandle(auth, { building })'))
  )
    return
  const match =
    /^((?:import \{ ([A-Za-z_$][\w$]*) \} from ['"]\.\/[\w./-]+['"];?\r?\n))export const handle = \2;?\r?\n?$/.exec(
      before,
    )
  const head = match?.[1]
  const hook = match?.[2]
  if (!head || !hook || ['building', 'auth', 'sequence', 'authHandle'].includes(hook)) {
    manual(io)
    return
  }
  const after =
    head +
    "import { sequence } from '@sveltejs/kit/hooks'\n" +
    file.text.replace(
      '= authHandle(auth, { building })',
      `= sequence(${hook}, authHandle(auth, { building }))`,
    )
  if (before === after) return
  io.out('Review src/hooks.server.ts')
  io.out(`- ${before.slice(head.length).trimEnd()}`)
  for (const line of after.slice(head.length).trimEnd().split('\n')) io.out(`+ ${line}`)
  if (!canApprove || !io.interactive || !io.ask) {
    manual(io)
    return
  }
  const answer = await io.ask(
    'Apply this change to src/hooks.server.ts and save a recovery copy?',
    false,
  )
  if (answer === undefined) throw new CliError('Setup canceled. No changes made.')
  if (!answer) {
    manual(io)
    return
  }
  const edit = { path, before, after }
  verifyHook(io, edit)
  return edit
}

/** Stop before creating other files if a reviewed hook is no longer current. */
export function verifyHook(io: CliIo, edit: Edit): void {
  assertSafePath(io.cwd, edit.path)
  const found = readPlainFile(edit.path, MAX_HOOK_SIZE)
  if (found.kind !== 'file' || found.text !== edit.before)
    throw new CliError('Hook changed. Review it again. No hook edits applied.')
  const backup = `${edit.path}.authward.bak`
  assertSafePath(io.cwd, backup)
  if (existsSync(backup)) throw new CliError(BACKUP_EXISTS)
}

/** Opens a new recovery copy. "wx" fails if one exists, even one that appeared a moment ago. */
function openBackup(path: string): number {
  try {
    return openSync(path, 'wx', 0o600)
  } catch (error) {
    throw codeOf(error) === 'EEXIST' ? new CliError(BACKUP_EXISTS) : error
  }
}

/** Recheck the approved file via the same handle used to write. Keep an exclusive recovery copy. */
export function applyHook(io: CliIo, edit: Edit): void {
  assertSafePath(io.cwd, edit.path)
  const fd = openSync(edit.path, 'r+')
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.nlink !== 1 || readFileSync(fd, 'utf8') !== edit.before)
      throw new CliError('Hook changed. Review it again. No hook edits applied.')
    const backup = `${edit.path}.authward.bak`
    assertSafePath(io.cwd, backup)
    const target = openBackup(backup)
    try {
      replace(target, edit.before)
    } finally {
      closeSync(target)
    }
    io.out(
      'Original saved as src/hooks.server.ts.authward.bak. Restore it only if you have made no further edits.',
    )
    try {
      replace(fd, edit.after)
    } catch {
      replace(fd, edit.before)
      throw new CliError('Could not update hook. Restored the original.')
    }
    io.out('Updated src/hooks.server.ts')
  } finally {
    closeSync(fd)
  }
}
function replace(fd: number, value: string): void {
  const bytes = new TextEncoder().encode(value)
  if (writeSync(fd, bytes, 0, bytes.length, 0) !== bytes.length)
    throw new CliError('Incomplete write. Check the recovery file.')
  ftruncateSync(fd, bytes.length)
}
