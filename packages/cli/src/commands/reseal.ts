import type { ResealReport } from '@authward/core'
import { CliError, type CliFlags, type CliIo } from '../io'
import { closeAdapter, loadAuth } from '../load-config'

const line = (name: string, count: number, text: string): string =>
  `  ${name}: ${count} ${count === 1 ? 'value' : 'values'} ${text}`

function describe(report: ResealReport, preview: boolean): string[] {
  const lines: string[] = []
  for (const { model, field, current, resealed, unreadable } of report.columns) {
    const name = `${model}.${field}`
    if (current + resealed + unreadable === 0) continue
    if (current > 0) lines.push(line(name, current, 'already on the current secret'))
    if (resealed > 0)
      lines.push(line(name, resealed, preview ? 'to move to the current secret' : 'moved'))
    if (unreadable > 0) lines.push(line(name, unreadable, 'that no secret opens'))
  }
  if (lines.length === 0) lines.push('  No sealed values are stored.')
  return ['Sealed values', ...lines]
}

/** Hashes can't be moved, so the person has to decide what happens to them. */
function describeKeyed(report: ResealReport): string[] {
  if (report.keyed.length === 0) return []
  const rows = report.keyed.map((k) => `  ${k.model}.${k.field}: ${k.rows} rows. ${k.note}`)
  return ['', 'Hashes that cannot be moved', ...rows]
}

const sum = (report: ResealReport, key: 'resealed' | 'unreadable'): number =>
  report.columns.reduce((total, column) => total + column[key], 0)

/**
 * Moves every encrypted value to the current secret, after a rotation. It shows what it found
 * first and asks before it writes, unless you pass --yes. `--preview` only shows. Run it with
 * the same AUTH_SECRET and AUTH_PREVIOUS_SECRETS as the app.
 * @returns 0 when nothing needs an old secret any more, else 1
 */
export async function resealCommand(flags: CliFlags, io: CliIo): Promise<number> {
  const loaded = await loadAuth(io.cwd, flags.config, flags.verbose)
  const { auth } = loaded
  if (!auth)
    throw new CliError(
      `${loaded.path} exports only authOptions, so there is no database here. Call auth.api.resealSecrets({ body: {} }) inside your app instead.`,
    )
  try {
    const found = await auth.api.resealSecrets({ body: { dryRun: true } })
    io.out([...describe(found, true), ...describeKeyed(found)].join('\n'))
    const waiting = sum(found, 'resealed')
    if (waiting === 0) return finish(io, found)
    if (flags.preview) return 1
    if (!flags.yes && !(await io.confirm(`Move ${waiting} to the current secret?`))) {
      io.err('Nothing changed.')
      return 1
    }
    const done = await auth.api.resealSecrets({ body: {} })
    io.out(`\nMoved ${sum(done, 'resealed')} to the current secret.`)
    return finish(io, done)
  } finally {
    await closeAdapter(loaded)
  }
}

function finish(io: CliIo, report: ResealReport): number {
  const unreadable = sum(report, 'unreadable')
  if (unreadable > 0)
    io.err(
      `${unreadable} could not be opened with any secret given. Add the secret they were made with to AUTH_PREVIOUS_SECRETS and run this again, or have them set up again.`,
    )
  if (report.remaining > 0)
    io.err(`${report.remaining} changed while this ran. Run it again before you drop a secret.`)
  if (unreadable > 0 || report.remaining > 0) return 1
  io.out('\nNo sealed value needs an old secret.')
  if (report.keyed.length > 0) io.out('Read the notes on hashes above before you remove it.')
  return 0
}
