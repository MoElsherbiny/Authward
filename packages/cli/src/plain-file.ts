import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  type Stats,
  writeFileSync,
} from 'node:fs'

/** What is at a path: a plain file, nothing, or something setup must leave alone. */
export type PlainFile =
  | { readonly kind: 'file'; readonly text: string; readonly stat: Stats }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unsafe' }

// Windows has neither flag. The comparison with `lstat` below covers links there.
const { O_NOFOLLOW = 0, O_NONBLOCK = 0, O_RDONLY, O_RDWR } = constants

/** The error code of a failed file call. */
export const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code

/** Opens a path, or says why not. Nothing is checked before it is open, so nothing can change. */
function open(path: string, mode: number): number | 'missing' | 'unsafe' {
  try {
    return openSync(path, mode | O_NOFOLLOW | O_NONBLOCK)
  } catch (error) {
    const found = lstatSync(path, { throwIfNoEntry: false })
    if (!found) return 'missing'
    if (!found.isFile()) return 'unsafe'
    throw error
  }
}

/** Whether the open file is a regular file with one name, and the path itself is not a link. */
function isPlain(path: string, stat: Stats): boolean {
  const named = lstatSync(path, { throwIfNoEntry: false })
  return stat.isFile() && stat.nlink === 1 && named?.ino === stat.ino && named.dev === stat.dev
}

/**
 * Reads a regular file that is not a link and has no second name. It opens the file once and
 * checks what it opened, so the file can't be swapped between the check and the read.
 */
export function readPlainFile(path: string, maxSize: number = Number.POSITIVE_INFINITY): PlainFile {
  const fd = open(path, O_RDONLY)
  if (typeof fd === 'string') return { kind: fd }
  try {
    const stat = fstatSync(fd)
    if (!isPlain(path, stat) || stat.size > maxSize) return { kind: 'unsafe' }
    return { kind: 'file', text: readFileSync(fd, 'utf8'), stat }
  } finally {
    closeSync(fd)
  }
}

/**
 * Adds text to the end of a plain file, if it still holds `before`.
 * @returns false when the file is gone, changed or not a plain file
 */
export function appendToPlainFile(path: string, before: string, text: string): boolean {
  const fd = open(path, O_RDWR)
  if (typeof fd === 'string') return false
  try {
    if (!isPlain(path, fstatSync(fd)) || readFileSync(fd, 'utf8') !== before) return false
    // The read left the position at the end of the file.
    writeFileSync(fd, text)
    return true
  } finally {
    closeSync(fd)
  }
}
