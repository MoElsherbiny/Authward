import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generatePrismaSchema, type PrismaProvider } from '@authward/prisma'
import { CliError, type CliFlags } from '../io'
import { type LoadedAuth, NO_ADAPTER } from '../load-config'
import type { Target } from './drift'
import { type DrizzleProvider, generateDrizzleSchema } from './drizzle'

const PROVIDERS: Readonly<Record<Target, readonly string[]>> = {
  drizzle: ['pg', 'mysql', 'sqlite'],
  prisma: ['postgresql', 'mysql', 'sqlite', 'sqlserver', 'cockroachdb'],
  sql: ['postgres', 'mysql', 'sqlite', 'mssql'],
}

const DEFAULT_PROVIDER: Readonly<Record<Target, string>> = {
  drizzle: 'pg',
  prisma: 'postgresql',
  sql: 'postgres',
}

/** A schema the CLI can write. */
export interface SchemaPlan {
  readonly target: Target
  readonly provider: string
  /** The PostgreSQL or SQL Server schema that holds the tables, when it isn't the default. */
  readonly schema: string | undefined
}

/** Which schema to write: from the flags, else from the adapter in the auth file. */
export function pickTarget(flags: CliFlags, loaded: LoadedAuth): Target {
  const wanted = flags.adapter ?? (loaded.adapter.id === 'kysely' ? 'sql' : loaded.adapter.id)
  if (wanted === 'drizzle' || wanted === 'prisma' || wanted === 'sql') return wanted
  if (wanted === NO_ADAPTER)
    throw new CliError(
      'Your auth file exports authOptions, so pass --adapter drizzle, prisma or sql.',
    )
  throw new CliError(
    `Can't generate a schema for the ${wanted} adapter. Pass --adapter drizzle, prisma or sql.`,
  )
}

/** The provider in the project's own Prisma schema, for a client that was never generated. */
function prismaFileProvider(cwd: string): string | undefined {
  const path = ['prisma/schema.prisma', 'schema.prisma', 'prisma/schema/schema.prisma']
    .map((candidate) => resolve(cwd, candidate))
    .find((candidate) => existsSync(candidate))
  if (!path) return undefined
  const text = readFileSync(path, 'utf8')
  const provider = /datasource\s+\w+\s*\{[^}]*?\bprovider\s*=\s*"(\w+)"/.exec(text)?.[1]
  return provider === 'postgres' ? 'postgresql' : provider
}

/** Works out the schema to write from the flags, the adapter and the project. */
export function planSchema(flags: CliFlags, loaded: LoadedAuth, cwd: string): SchemaPlan {
  const target = pickTarget(flags, loaded)
  const { adapter } = loaded
  // An adapter speaks for its own schema only: `mysql` in Drizzle is no Prisma provider choice.
  const own = target === adapter.id || (target === 'sql' && adapter.id === 'kysely')
  const known = own ? (target === 'sql' ? adapter.type : adapter.provider) : undefined
  const fallback = target === 'prisma' ? prismaFileProvider(cwd) : undefined
  const provider =
    flags.provider ??
    (typeof known === 'string' ? known : undefined) ??
    fallback ??
    DEFAULT_PROVIDER[target]
  if (!PROVIDERS[target].includes(provider))
    throw new CliError(`--provider for ${target} must be one of: ${PROVIDERS[target].join(', ')}.`)
  const fromAdapter = adapter.databaseSchema ?? adapter.schema
  const schema = flags.schema ?? (typeof fromAdapter === 'string' ? fromAdapter : undefined)
  if (schema !== undefined && /^(mysql|sqlite)$/.test(provider))
    throw new CliError(`--schema works with PostgreSQL and SQL Server, not ${provider}.`)
  return { target, provider, schema }
}

/** Writes the whole schema as text. */
export async function renderSchema(plan: SchemaPlan, loaded: LoadedAuth): Promise<string> {
  const { tables, ids } = loaded
  const { target, provider } = plan
  const schema = plan.schema === undefined ? {} : { schema: plan.schema }
  if (target === 'drizzle')
    return generateDrizzleSchema(tables, { provider: provider as DrizzleProvider, ids, ...schema })
  if (target === 'prisma')
    return generatePrismaSchema(tables, { provider: provider as PrismaProvider, ids, ...schema })
  const { generateSchemaSQL } = await import('@authward/kysely')
  const options = { type: provider as 'postgres', tables, ids, ...schema }
  return `${generateSchemaSQL(options).join('\n\n')}\n`
}
