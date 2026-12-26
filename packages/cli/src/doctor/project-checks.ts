import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isGitIgnored } from '../git-ignore'
import { compareVersions } from '../version'
import { error, type Finding, ok, warn } from './types'

export { compareVersions } from '../version'

const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local', '.dev.vars']

/** Security fixes, newest first. A package below `fixedIn` has the problem. */
export interface Advisory {
  readonly package: string
  readonly fixedIn: string
  readonly summary: string
}

/** Known problems in released Authward versions. None so far. */
export const ADVISORIES: readonly Advisory[] = []

function envFileChecks(cwd: string): Finding[] {
  const present = ENV_FILES.filter((name) => existsSync(join(cwd, name)))
  if (present.length === 0) return []
  const exposed = present.filter((name) => !isGitIgnored(cwd, name))
  if (exposed.length === 0) return [ok(`${present.join(', ')} kept out of git.`)]
  return [error(`${exposed.join(', ')} is not in .gitignore, so your secrets could be committed.`)]
}

/** The version of a published package. A private one is a workspace's own, never a release. */
function readVersion(manifest: string): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as {
      version?: unknown
      private?: unknown
    }
    return typeof pkg.version === 'string' && pkg.private !== true ? pkg.version : undefined
  } catch {
    return undefined
  }
}

function collectFrom(folder: string, found: Map<string, string>): void {
  if (!existsSync(folder)) return
  for (const name of readdirSync(folder)) {
    const key = `@authward/${name}`
    if (found.has(key)) continue
    const manifest = join(folder, name, 'package.json')
    if (!existsSync(manifest)) continue
    const version = readVersion(manifest)
    if (version) found.set(key, version)
  }
}

/** The installed `@authward/*` packages and their versions, walking up like Node resolution. */
export function installedVersions(cwd: string): Map<string, string> {
  const found = new Map<string, string>()
  let dir = resolve(cwd)
  for (;;) {
    collectFrom(join(dir, 'node_modules', '@authward'), found)
    const parent = dirname(dir)
    if (parent === dir) return found
    dir = parent
  }
}

/** Finds known-vulnerable and mismatched Authward versions. */
export function versionChecks(
  installed: ReadonlyMap<string, string>,
  advisories: readonly Advisory[] = ADVISORIES,
): Finding[] {
  if (installed.size === 0) return []
  const findings: Finding[] = []
  for (const advisory of advisories) {
    const version = installed.get(advisory.package)
    if (version && compareVersions(version, advisory.fixedIn) < 0)
      findings.push(
        error(`${advisory.package}@${version}: ${advisory.summary} Update to ${advisory.fixedIn}.`),
      )
  }
  const versions = new Set(installed.values())
  if (versions.size > 1)
    findings.push(warn(`Authward packages have mixed versions: ${[...versions].join(', ')}.`))
  if (findings.length === 0)
    findings.push(ok('No known security problems in your Authward versions.'))
  return findings
}

/** Checks `.env` files and installed versions. */
export function projectChecks(cwd: string): Finding[] {
  return [...envFileChecks(cwd), ...versionChecks(installedVersions(cwd))]
}
