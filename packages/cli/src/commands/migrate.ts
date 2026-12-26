import type { KyselyAdapter, MigrationPlan } from '@authward/kysely'
import { CliError, type CliFlags, type CliIo } from '../io'
import { type LoadedAuth, loadAuth } from '../load-config'

/** The Kysely adapter of an auth file. */
export function kyselyOf(adapter: Record<string, unknown>): KyselyAdapter {
  if (adapter.id !== 'kysely' || !adapter.kysely)
    throw new CliError(
      `\`migrate\` works with the Kysely adapter. For ${String(adapter.id)}, run \`npx @authward/cli generate\` and use your own migration tool.`,
    )
  return adapter as unknown as KyselyAdapter
}

/** Compares the database with the tables the auth file needs. */
export async function migrationPlan(loaded: LoadedAuth): Promise<MigrationPlan> {
  const { kysely, type, schema, transactions } = kyselyOf(loaded.adapter)
  const { getMigrations } = await import('@authward/kysely')
  return getMigrations(kysely, {
    type,
    tables: loaded.tables,
    ids: loaded.ids,
    ...(schema === undefined ? {} : { schema }),
    // MySQL commits after every schema change, so it never runs them in one transaction.
    ...(type === 'mysql' ? {} : { transactions }),
  })
}

const some = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

/**
 * Creates missing tables, columns, unique constraints and indexes, with the Kysely adapter. It
 * shows the SQL first and asks before it runs, unless you pass --yes. It never drops or
 * changes existing columns, and a run that failed can be run again.
 */
export async function migrateCommand(flags: CliFlags, io: CliIo): Promise<number> {
  const loaded = await loadAuth(io.cwd, flags.config, flags.verbose)
  const adapter = kyselyOf(loaded.adapter)
  try {
    const plan = await migrationPlan(loaded)
    if (plan.toCreate.length + plan.toAdd.length + plan.toIndex.length === 0) {
      io.out('The database is up to date.')
      return 0
    }
    io.out(`${plan.compile().join('\n')}\n`)
    if (!flags.yes && !(await io.confirm('Run these statements?'))) {
      io.err('Nothing changed.')
      return 1
    }
    await plan.run()
    const added = plan.toAdd.reduce((total, change) => total + change.columns.length, 0)
    const keys = plan.toIndex.reduce((total, change) => total + change.keys.length, 0)
    io.out(
      `Created ${some(plan.toCreate.length, 'table', 'tables')} and added ${some(added, 'column', 'columns')} and ${some(keys, 'index', 'indexes')}.`,
    )
    return 0
  } finally {
    await adapter.kysely.destroy()
  }
}
