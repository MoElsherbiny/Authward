import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// A plain version such as 1.2.3 or 1.0.0-alpha.1. Package managers start through a shell on
// Windows, so nothing else read from a project may reach their arguments.
const PLAIN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const SEMVER = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/
const NUMERIC = /^\d+$/

/** True when `value` is a plain SemVer string safe to pass to a package manager. */
export function isPlainVersion(value: string): boolean {
  return PLAIN.test(value)
}

function parseSemver(version: string): { core: number[]; pre: string[] } {
  const withoutBuild = version.split('+')[0] ?? ''
  const dash = withoutBuild.indexOf('-')
  const corePart = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash)
  const prePart = dash === -1 ? '' : withoutBuild.slice(dash + 1)
  return {
    core: corePart.split('.').map(Number),
    pre: prePart === '' ? [] : prePart.split('.'),
  }
}

function compareIdentifier(left: string, right: string): number {
  const leftNum = NUMERIC.test(left)
  const rightNum = NUMERIC.test(right)
  if (leftNum && rightNum) return Number(left) - Number(right)
  if (leftNum !== rightNum) return leftNum ? -1 : 1
  if (left === right) return 0
  return left < right ? -1 : 1
}

function comparePrerelease(left: readonly string[], right: readonly string[]): number {
  if (left.length === 0 && right.length === 0) return 0
  if (left.length === 0) return 1
  if (right.length === 0) return -1
  const count = Math.min(left.length, right.length)
  for (let index = 0; index < count; index++) {
    const difference = compareIdentifier(left[index] ?? '', right[index] ?? '')
    if (difference !== 0) return difference
  }
  return left.length - right.length
}

/** Compares two SemVer strings, ordering prereleases below their release version. */
export function compareVersions(a: string, b: string): number {
  const left = parseSemver(a)
  const right = parseSemver(b)
  for (let index = 0; index < 3; index++) {
    const difference = (left.core[index] ?? 0) - (right.core[index] ?? 0)
    if (difference !== 0) return difference
  }
  return comparePrerelease(left.pre, right.pre)
}

function manifestVersion(path: string | URL): string | undefined {
  try {
    const { version } = JSON.parse(readFileSync(path, 'utf8')) as { version?: unknown }
    return typeof version === 'string' && PLAIN.test(version) ? version : undefined
  } catch {
    return undefined
  }
}

/** The version of this CLI. Every Authward package is released with the same one. */
export function cliVersion(): string {
  // Both src/version.ts and the built dist files sit one folder below package.json.
  return manifestVersion(new URL('../package.json', import.meta.url)) ?? '0.0.0'
}

/**
 * The Authward version `init` installs: the one the project already uses, or this CLI's own,
 * so the packages always match each other and the code `init` writes.
 */
export function authwardVersion(cwd: string, range: string | undefined): string {
  if (range === undefined) return cliVersion()
  const installed = manifestVersion(join(cwd, 'node_modules/@authward/core/package.json'))
  if (installed) return installed
  const base = range.replace(/^[\^~]/, '')
  return PLAIN.test(base) ? base : cliVersion()
}

/** Whether the version a range names, such as `^1.4.0`, is later than another version. */
export function isNewer(range: string, than: string): boolean {
  const left = SEMVER.exec(range)?.[1]
  const right = SEMVER.exec(than)?.[1]
  return left !== undefined && right !== undefined && compareVersions(left, right) > 0
}

/** Whether a range already pins or targets this exact version (such as `1.2.0` or `^1.2.0`). */
export function matchesVersion(range: string, target: string): boolean {
  const stripped = range.trim().replace(/^[\^~]/, '')
  return PLAIN.test(stripped) && compareVersions(stripped, target) === 0
}
