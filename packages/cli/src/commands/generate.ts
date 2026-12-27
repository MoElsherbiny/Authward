import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import { riskyColumns, schemaDrift, type Target } from '../generators/drift'
import { planSchema, renderSchema, type SchemaPlan } from '../generators/render'
import { readSnapshot, snapshotPath, sqlSince, writeSnapshot } from '../generators/snapshot'
import { CliError, type CliFlags, type CliIo } from '../io'
import { closeAdapter, type LoadedAuth, loadAuth } from '../load-config'

const OUTPUT: Readonly<Record<Target, string>> = {
  drizzle: 'auth-schema.ts',
  prisma: 'auth.prisma',
  sql: 'auth-schema.sql',
}

const NEXT_STEP: Readonly<Record<Target, string>> = {
  drizzle:
    'Pass it to drizzleAdapter as `schema`, then run `drizzle-kit generate` and `drizzle-kit migrate`.',
  prisma:
    'Copy the models into schema.prisma (or keep the file in your prisma folder), then run `prisma migrate dev`.',
  sql: 'Run it against your database, or use `npx @authward/cli migrate` with the Kysely adapter.',
}

interface Job {
  readonly plan: SchemaPlan
  readonly loaded: LoadedAuth
  readonly output: string
  /** The output path as shown to the person. */
  readonly shown: string
  readonly io: CliIo
}

function report(io: CliIo, problems: readonly string[]): void {
  for (const problem of problems.slice(0, 20)) io.out(`  ${problem}`)
  if (problems.length > 20) io.out(`  and ${problems.length - 20} more`)
}

/** `--check`: fails when the file, or the SQL files together, lack something. */
async function check({ plan, loaded, output, shown, io }: Job): Promise<number> {
  const existing = plan.target === 'sql' ? readSnapshot(snapshotPath(output)) : undefined
  let problems: string[]
  if (existing)
    problems = (await sqlSince(existing, plan, loaded)).map((statement) => `missing: ${statement}`)
  else {
    if (!existsSync(output)) throw new CliError(`There is no ${shown} to check.`)
    const expected = await renderSchema(plan, loaded)
    problems = schemaDrift(plan.target, loaded.tables, expected, readFileSync(output, 'utf8'))
  }
  if (problems.length === 0) {
    io.out(`${existing ? 'Your SQL files are' : `${shown} is`} up to date.`)
    return 0
  }
  io.err(`${existing ? 'Your SQL files are' : `${shown} is`} out of date.`)
  report(io, problems)
  return 1
}

/** `--diff`: writes only what changed since the last SQL file. */
async function diff({ plan, loaded, output, shown, io }: Job): Promise<number> {
  if (plan.target !== 'sql') throw new CliError('--diff writes SQL. Pass --adapter sql.')
  const snapshot = snapshotPath(output)
  const existing = readSnapshot(snapshot)
  if (!existing)
    throw new CliError(
      `There is no ${relative(io.cwd, snapshot) || snapshot}. Run \`generate --adapter sql\` without --diff for the first file.`,
    )
  const statements = await sqlSince(existing, plan, loaded)
  if (statements.length === 0) {
    io.out('Nothing changed since the last file.')
    return 0
  }
  await mkdir(dirname(output), { recursive: true })
  try {
    // "wx" fails if the file exists, even one that appeared a moment ago.
    await writeFile(output, `${statements.join('\n\n')}\n`, { flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    throw new CliError(`${shown} exists. Pass --output with the name of a new migration.`)
  }
  await writeSnapshot(snapshot, loaded)
  io.out(`Wrote ${shown} with ${statements.length} changes.`)
  return 0
}

async function write({ plan, loaded, output, shown, io }: Job, yes: boolean): Promise<number> {
  const { target, provider } = plan
  const expected = await renderSchema(plan, loaded)
  if (existsSync(output)) {
    const actual = readFileSync(output, 'utf8')
    const changes = schemaDrift(target, loaded.tables, expected, actual)
    if (changes.length > 0) io.out(`Changes to ${shown}:`)
    report(io, changes)
    const risky = riskyColumns(target, loaded.tables, actual)
    if (risky.length > 0)
      io.out(
        `Required, with no default: ${risky.join(', ')}. Adding them fails while the table has rows. Give the field a defaultValue, or fill the column in your migration first.`,
      )
    if (!yes && !(await io.confirm(`Replace ${shown}?`))) {
      io.err('Nothing written.')
      return 1
    }
  }
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, expected)
  if (target === 'sql') await writeSnapshot(snapshotPath(output), loaded)
  io.out(`Wrote ${shown} (${target}, ${provider}, ${loaded.tables.length} tables).`)
  if (target === 'prisma' && provider === 'sqlserver')
    io.out('Add previewFeatures = ["partialIndexes"] to the generator block of schema.prisma.')
  io.out(NEXT_STEP[target])
  return 0
}

/**
 * Writes the schema your auth setup needs: a Drizzle schema, Prisma models or plain
 * SQL. It asks before it replaces a file, unless you pass --yes. With --check it writes
 * nothing and exits with 1 when the file is out of date, for CI. With --diff it writes only
 * what changed since the last SQL file, for tools that apply plain files, such as Wrangler.
 */
export async function generateCommand(flags: CliFlags, io: CliIo): Promise<number> {
  const loaded = await loadAuth(io.cwd, flags.config, flags.verbose)
  try {
    const plan = planSchema(flags, loaded, io.cwd)
    const output = resolve(io.cwd, flags.output ?? OUTPUT[plan.target])
    const job: Job = { plan, loaded, output, shown: relative(io.cwd, output) || output, io }
    if (flags.check) return await check(job)
    return flags.diff ? await diff(job) : await write(job, flags.yes === true)
  } finally {
    await closeAdapter(loaded)
  }
}
