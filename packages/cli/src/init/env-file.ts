import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isGitIgnored } from '../git-ignore'
import { appendToPlainFile, codeOf, readPlainFile } from '../plain-file'
import type { Framework } from './options'
import type { SecretResult } from './steps'

/** The env file each framework reads in development. */
export function envFileFor(framework: Framework): string {
  if (framework === 'next') return '.env.local'
  if (framework === 'cloudflare') return '.dev.vars'
  return '.env'
}

/** Makes a new env file that only its owner can read. False if one appeared a moment ago. */
function createEnvFile(path: string, text: string): boolean {
  try {
    writeFileSync(path, text, { flag: 'wx', mode: 0o600 })
    return true
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return false
    throw error
  }
}

/**
 * Adds AUTH_SECRET to the env file, only when git ignores that file. A secret already
 * there is kept, so sessions people have stay valid.
 */
export function writeSecret(cwd: string, file: string, secret: string): SecretResult {
  const path = join(cwd, file)
  if (!isGitIgnored(cwd, file)) return { kind: 'skipped', file }
  const found = readPlainFile(path)
  if (found.kind === 'unsafe') return { kind: 'skipped', file }
  const current = found.kind === 'file' ? found.text : ''
  if (/^\s*AUTH_SECRET\s*=/m.test(current)) return { kind: 'present', file }
  const gap = current === '' || current.endsWith('\n') ? '' : '\n'
  const line = `${gap}AUTH_SECRET=${secret}\n`
  const written =
    found.kind === 'file' ? appendToPlainFile(path, current, line) : createEnvFile(path, line)
  return { kind: written ? 'written' : 'skipped', file }
}
