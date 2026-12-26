import { configChecks } from '../doctor/config-checks'
import { productionChecks } from '../doctor/production'
import { projectChecks } from '../doctor/project-checks'
import { schemaFileCheck } from '../doctor/schema-check'
import { secretChecks } from '../doctor/secret-checks'
import { type Finding, type Level, ok, warn } from '../doctor/types'
import { urlChecks } from '../doctor/url-checks'
import type { CliFlags, CliIo } from '../io'
import { closeAdapter, type LoadedAuth, loadAuth, NO_ADAPTER } from '../load-config'
import { migrationPlan } from './migrate'

const MARKS: Record<Level, string> = { ok: '✓', info: '·', warn: '!', error: '✗' }

/** Reads, never writes: it lists what `migrate` would change. */
async function migrationCheck(loaded: LoadedAuth, flags: CliFlags, cwd: string): Promise<Finding> {
  const adapter = loaded.adapter
  if (adapter.id !== 'kysely' || !adapter.kysely) return schemaFileCheck(loaded, flags, cwd)
  try {
    const plan = await migrationPlan(loaded)
    const changes = plan.toCreate.length + plan.toAdd.length + plan.toIndex.length
    if (changes === 0) return ok('The database schema is up to date.')
    return warn(`The database needs ${changes} schema changes. Run \`npx @authward/cli migrate\`.`)
  } catch {
    return warn('Could not verify the database schema. Check connectivity and permissions.')
  }
}

function summary(findings: readonly Finding[]): string {
  const errors = findings.filter((finding) => finding.level === 'error').length
  const warnings = findings.filter((finding) => finding.level === 'warn').length
  if (errors + warnings === 0) return 'No problems found.'
  return `${errors} ${errors === 1 ? 'problem' : 'problems'} and ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}.`
}

/**
 * Checks your setup for security mistakes: where the secret lives and how strong it is,
 * baseURL and trusted origins, cookie and CSRF settings, rate limits, email callbacks,
 * plugin order, `.env` files outside git, the database schema and known-vulnerable
 * versions. It exits with 1 when it finds a problem, so it can run in CI.
 */
export async function doctorCommand(flags: CliFlags, io: CliIo): Promise<number> {
  const loaded = await loadAuth(io.cwd, flags.config, flags.verbose)
  const env = process.env
  try {
    const findings = [
      ...secretChecks(loaded.options, env),
      ...urlChecks(loaded.options, env),
      ...configChecks(loaded.options, loaded.adapter.id === NO_ADAPTER),
      ...projectChecks(io.cwd),
      await migrationCheck(loaded, flags, io.cwd),
      ...(flags.production ? productionChecks(loaded, env) : []),
    ]
    io.out(`Checked ${loaded.path}\n`)
    for (const finding of findings) io.out(`${MARKS[finding.level]} ${finding.message}`)
    io.out(`\n${summary(findings)}`)
    return findings.some(
      (finding) => finding.level === 'error' || (flags.production && finding.level === 'warn'),
    )
      ? 1
      : 0
  } finally {
    await closeAdapter(loaded)
  }
}
