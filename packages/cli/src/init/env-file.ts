import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isGitIgnored } from '../git-ignore'
import type { Framework } from './options'
import type { SecretResult } from './steps'

/** The env file each framework reads in development. */
export function envFileFor(framework: Framework): string {
  if (framework === 'next') return '.env.local'
  if (framework === 'cloudflare') return '.dev.vars'
  return '.env'
}

function unsafeFile(path: string): boolean {
  try {
    const stat = lstatSync(path)
    return !stat.isFile() || stat.nlink !== 1
  } catch {
    return false
  }
}

/**
 * Adds AUTH_SECRET to the env file, only when git ignores that file. A secret already
 * there is kept, so sessions people have stay valid.
 */
export function writeSecret(cwd: string, file: string, secret: string): SecretResult {
  const path = join(cwd, file)
  if (!isGitIgnored(cwd, file) || unsafeFile(path)) return { kind: 'skipped', file }
  const current = existsSync(path) ? readFileSync(path, 'utf8') : ''
  if (/^\s*AUTH_SECRET\s*=/m.test(current)) return { kind: 'present', file }
  const gap = current === '' || current.endsWith('\n') ? '' : '\n'
  // 0o600: only the owner can read a new env file.
  writeFileSync(path, `${gap}AUTH_SECRET=${secret}\n`, { flag: 'a', mode: 0o600 })
  return { kind: 'written', file }
}
