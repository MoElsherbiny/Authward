import {
  type Adapter,
  type AdapterDriver,
  AuthwardError,
  createAdapter,
  type DriverFindMany,
  type DriverQuery,
  type Row,
  type TableDefinition,
} from '@authward/core'
import {
  type Client,
  type Delegate,
  delegateOf,
  type ModelNames,
  providerOf,
  schemaProblems,
} from './client'
import { escapesText, exactWhereChunks, sortAndSlice } from './exact-text'
import type { PrismaProvider } from './prisma-schema'
import { buildWhere, type PrismaWhere } from './where'

/** Settings for {@link prismaAdapter}. */
export interface PrismaAdapterOptions {
  /**
   * The Prisma client property for each table, when it isn't the table name in
   * camel case. For example `{ users: 'user' }` when `model User` maps to `users`.
   */
  readonly models?: Readonly<Record<string, string>>
  /** The database behind the client. Default: what the client says it was generated for. */
  readonly provider?: PrismaProvider
}

/** The Prisma adapter. `provider` tells the CLI which schema to write. */
export type PrismaAdapter = Adapter & {
  readonly provider?: PrismaProvider
  /** What the generated client lacks, such as a new column. Empty when it is complete. */
  schemaProblems(): readonly string[]
}

interface DriverConfig {
  readonly models: ModelNames
  readonly provider: PrismaProvider | undefined
}

const idOf = (table: TableDefinition): string => table.columns[0]?.name ?? 'id'

/** Prisma throws P2025 when another request removed the row first. */
function ifGone(error: unknown): null {
  if ((error as { code?: unknown } | null)?.code === 'P2025') return null
  throw error
}

function orderByOf(
  id: string,
  sortBy: DriverFindMany['sortBy'],
  paged: boolean,
): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = []
  if (sortBy) result.push({ [sortBy.field]: sortBy.direction })
  if ((sortBy || paged) && sortBy?.field !== id) result.push({ [id]: 'asc' })
  return result
}

async function runFindMany(
  delegate: Delegate,
  chunks: readonly PrismaWhere[],
  query: DriverFindMany,
): Promise<Row[]> {
  const { table, limit, offset, sortBy } = query
  const id = idOf(table)
  const orderBy = orderByOf(id, sortBy, limit !== undefined || offset !== undefined)
  const orderOpt = orderBy.length > 0 ? { orderBy } : {}
  const [single] = chunks
  if (chunks.length === 1 && single !== undefined) {
    return delegate.findMany({
      where: single,
      ...(limit === undefined ? {} : { take: limit }),
      ...(offset === undefined ? {} : { skip: offset }),
      ...orderOpt,
    })
  }
  const perChunk = limit === undefined ? undefined : limit + (offset ?? 0)
  const takeOpt = perChunk === undefined ? {} : { take: perChunk }
  const all: Row[] = []
  for (const where of chunks) {
    all.push(...(await delegate.findMany({ where, ...takeOpt, ...orderOpt })))
  }
  return sortAndSlice(all, id, sortBy, offset ?? 0, limit)
}

function prismaDriver(client: Client, config: DriverConfig, inTransaction = false): AdapterDriver {
  const model = (table: TableDefinition): Delegate => delegateOf(client, table, config.models)
  const escapes = escapesText(config.provider)
  const conditions = async ({ table, where }: DriverQuery): Promise<readonly PrismaWhere[]> => {
    if (escapes) return [buildWhere(table, where, true)]
    return exactWhereChunks(table, where, () => model(table))
  }
  const both = (left: PrismaWhere, right: PrismaWhere): PrismaWhere =>
    Object.keys(right).length === 0 ? left : { AND: [left, right] }
  const firstMatch = async (
    table: TableDefinition,
    chunks: readonly PrismaWhere[],
  ): Promise<{ readonly id: unknown; readonly matching: PrismaWhere } | null> => {
    const id = idOf(table)
    for (const matching of chunks) {
      const found = (await model(table).findFirst({ where: matching, select: { [id]: true } }))?.[
        id
      ]
      if (found !== undefined) return { id: found, matching }
    }
    return null
  }

  const driver: AdapterDriver = {
    create: ({ table, data }) => model(table).create({ data }),
    findOne: async (query) => {
      for (const where of await conditions(query)) {
        const found = await model(query.table).findFirst({ where })
        if (found) return found
      }
      return null
    },
    findMany: async (query) => runFindMany(model(query.table), await conditions(query), query),
    update: async (query) => {
      const { table, update } = query
      const found = await firstMatch(table, await conditions(query))
      if (!found) return null
      const where = both({ [idOf(table)]: found.id }, found.matching)
      if (Object.keys(update).length === 0) return model(table).findFirst({ where })
      const changed = await model(table).updateMany({ where, data: update }).catch(ifGone)
      return changed?.count ? model(table).findFirst({ where: { [idOf(table)]: found.id } }) : null
    },
    updateMany: async (query) => {
      let total = 0
      for (const where of await conditions(query)) {
        total +=
          Object.keys(query.update).length === 0
            ? await model(query.table).count({ where })
            : (await model(query.table).updateMany({ where, data: query.update })).count
      }
      return total
    },
    increment: async (query) => {
      const { table, field, amount, update } = query
      const spec = table.columns.find((column) => column.name === field)
      const data = { ...update, [field]: { increment: amount } }
      let total = 0
      for (const where of await conditions(query)) {
        // Prisma leaves NULL as NULL when it adds, so an empty column becomes 0 first.
        if (spec && !spec.required)
          await model(table).updateMany({
            where: both({ [field]: null }, where),
            data: { [field]: 0 },
          })
        total += (await model(table).updateMany({ where, data })).count
      }
      return total
    },
    delete: async (query) => {
      const { table } = query
      const found = await firstMatch(table, await conditions(query))
      if (!found) return
      await model(table)
        .deleteMany({ where: both({ [idOf(table)]: found.id }, found.matching) })
        .catch(ifGone)
    },
    deleteMany: async (query) => {
      let total = 0
      for (const where of await conditions(query))
        total += (await model(query.table).deleteMany({ where })).count
      return total
    },
    count: async (query) => {
      let total = 0
      for (const where of await conditions(query))
        total += await model(query.table).count({ where })
      return total
    },
  }
  const close =
    !inTransaction && typeof client.$disconnect === 'function'
      ? client.$disconnect.bind(client)
      : undefined
  const transaction =
    typeof client.$transaction === 'function'
      ? (() => {
          const runTransaction = client.$transaction.bind(client)
          return <R>(run: (tx: AdapterDriver) => Promise<R>): Promise<R> =>
            runTransaction<R>((tx) => run(prismaDriver(tx, config, true)))
        })()
      : undefined
  return {
    ...driver,
    ...(transaction ? { transaction } : {}),
    ...(close ? { close } : {}),
  }
}

/** Set by the CLI while it loads an auth file, so `generate` can fix an outdated schema. */
const schemaCheckOff = (): boolean => Symbol.for('authward.cli') in globalThis

/**
 * An adapter for Prisma on PostgreSQL, MySQL, SQLite, SQL Server or CockroachDB.
 * Prisma binds every value as a parameter. Field names in your Prisma models are the
 * column names Authward uses, which is what `npx @authward/cli generate` writes.
 * @example
 * const auth = createAuth({ database: prismaAdapter(new PrismaClient()) })
 */
export function prismaAdapter(prisma: object, options: PrismaAdapterOptions = {}): PrismaAdapter {
  const client = prisma as Client
  const provider = options.provider ?? providerOf(client)
  let problems: readonly string[] = []
  const adapter = createAdapter({
    id: 'prisma',
    // Prisma has no Json type on SQL Server, so JSON is stored as text there.
    capabilities: { dates: true, booleans: true, json: provider !== 'sqlserver' },
    driver: ({ tables }) => {
      problems = schemaProblems(client, tables, options.models)
      if (problems[0] && !schemaCheckOff())
        throw new AuthwardError('INVALID_OPTIONS', {
          message: `The Prisma client is out of date: ${problems.slice(0, 5).join(', ')}. Run "npx @authward/cli generate --adapter prisma" and migrate.`,
        })
      return prismaDriver(client, { models: options.models, provider })
    },
  })
  return Object.assign(adapter, {
    ...(provider ? { provider } : {}),
    schemaProblems: () => problems,
  })
}
