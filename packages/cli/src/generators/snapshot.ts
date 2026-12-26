import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ExistingTable } from '@authward/kysely'
import { CliError } from '../io'
import type { LoadedAuth } from '../load-config'
import type { SchemaPlan } from './render'

/** The file next to your SQL files that says which tables they already create. */
export const SNAPSHOT_FILE = 'authward-schema.json'

/** The path of the snapshot for an output file. */
export const snapshotPath = (output: string): string => join(dirname(output), SNAPSHOT_FILE)

/** Reads a snapshot, or `undefined` when there is none yet. */
export function readSnapshot(path: string): readonly ExistingTable[] | undefined {
  if (!existsSync(path)) return undefined
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as { tables?: unknown }
    if (Array.isArray(value.tables)) return value.tables as ExistingTable[]
  } catch {
    // Reported below, with the same advice.
  }
  throw new CliError(`${path} is not a schema snapshot. Restore it from git.`)
}

/** Saves what the SQL files create, once they include the current tables. */
export async function writeSnapshot(path: string, loaded: LoadedAuth): Promise<void> {
  const { schemaSnapshot } = await import('@authward/kysely')
  const note = 'Written by `npx @authward/cli generate`. Commit it with your SQL files.'
  writeFileSync(
    path,
    `${JSON.stringify({ note, tables: schemaSnapshot(loaded.tables) }, null, 2)}\n`,
  )
}

/** The statements that take the snapshot's tables to the current ones. */
export async function sqlSince(
  existing: readonly ExistingTable[],
  plan: SchemaPlan,
  loaded: LoadedAuth,
): Promise<string[]> {
  const { generateSchemaSQL } = await import('@authward/kysely')
  return generateSchemaSQL({
    type: plan.provider as 'postgres',
    tables: loaded.tables,
    ids: loaded.ids,
    existing,
    ...(plan.schema === undefined ? {} : { schema: plan.schema }),
  })
}
