import {
  type AdapterDriver,
  AuthwardError,
  type DriverFindMany,
  type DriverQuery,
  type Row,
} from '@authward/core'
import { and, asc, count, desc, eq, type SQL, sql } from 'drizzle-orm'
import type { DrizzleProvider } from './runtime-tables'
import { isSyncSqlite, type SyncSqlite, withSyncTransactions } from './sync-sqlite'
import type { MappedTable } from './table-map'
import { buildWhere } from './where'

/**
 * The part of a Drizzle database the adapter calls. Drizzle's own types differ per
 * dialect and driver, so the adapter works through this loose shape.
 */
export interface DrizzleLike extends SyncSqlite {
  select(fields?: object): Chain
  insert(table: unknown): Chain
  update(table: unknown): Chain
  delete(table: unknown): Chain
  transaction?<R>(run: (tx: DrizzleLike) => Promise<R>): Promise<R>
}

/** A query builder step: every method returns the next step, and awaiting runs it. */
interface Chain extends PromiseLike<unknown> {
  from(table: unknown): Chain
  where(condition: SQL | undefined): Chain
  orderBy(...order: SQL[]): Chain
  limit(count: number): Chain
  offset(count: number): Chain
  values(row: Row): Chain
  set(row: Row): Chain
  returning(fields?: object): Chain
  $returningId(): Chain
}

type OnTable = Pick<DriverQuery, 'table'>

interface DriverConfig {
  readonly provider: DrizzleProvider
  readonly tables: ReadonlyMap<string, MappedTable>
  readonly transactions: boolean
}

interface MysqlResult {
  readonly affectedRows?: number
  readonly rowsAffected?: number
  readonly numAffectedRows?: number | bigint
}

/** mysql2 says `affectedRows`; PlanetScale and TiDB Serverless say `rowsAffected`. */
function mysqlChanges(answer: unknown): number {
  const result = (Array.isArray(answer) ? answer[0] : answer) as MysqlResult | undefined
  const changes = result?.affectedRows ?? result?.rowsAffected ?? result?.numAffectedRows
  if (changes === undefined || changes === null)
    throw new AuthwardError('INTERNAL_ERROR', {
      message:
        'This MySQL driver does not say how many rows changed, so Authward cannot tell whether a one-time token was used. Use mysql2, PlanetScale or TiDB Serverless.',
    })
  return Number(changes)
}

interface ClosableClient {
  end?(): unknown
  close?(): unknown
}

function closeOf(db: DrizzleLike): (() => Promise<void>) | undefined {
  const client = db.$client as ClosableClient | undefined
  if (!client || (typeof client !== 'object' && typeof client !== 'function')) return undefined
  if (typeof client.end === 'function') {
    const end = client.end.bind(client)
    return async () => {
      await end()
    }
  }
  if (typeof client.close === 'function') {
    const close = client.close.bind(client)
    return async () => {
      await close()
    }
  }
  return undefined
}

/** An Authward driver that runs every query through Drizzle, as bound parameters. */
export function drizzleDriver(
  db: DrizzleLike,
  config: DriverConfig,
  inTransaction = false,
): AdapterDriver {
  const { provider } = config
  const mapped = (args: OnTable): MappedTable => {
    const table = config.tables.get(args.table.name)
    if (!table)
      throw new AuthwardError('INTERNAL_ERROR', { message: `Unknown table "${args.table.name}".` })
    return table
  }
  const idName = (args: OnTable): string => args.table.columns[0]?.name ?? 'id'
  const whereOf = (args: DriverQuery): SQL | undefined => {
    const table = mapped(args)
    return buildWhere(args.where, (name) => table.column(name), provider)
  }
  const rows = async (query: PromiseLike<unknown>, table: MappedTable): Promise<Row[]> =>
    ((await query) as Row[]).map((row) => table.toColumns(row))
  const byId = async (args: OnTable, id: unknown): Promise<Row | null> => {
    const table = mapped(args)
    const query = db
      .select()
      .from(table.table)
      .where(eq(table.column(idName(args)), id))
      .limit(1)
    return (await rows(query, table))[0] ?? null
  }
  const firstId = async (args: DriverQuery): Promise<unknown> => {
    const table = mapped(args)
    const query = db
      .select({ id: table.column(idName(args)) })
      .from(table.table)
      .where(whereOf(args))
    const found = (await query.limit(1)) as Row[]
    return found[0]?.id
  }
  /** The id comes last, so rows that tie keep one order from page to page. */
  const orderOf = (args: DriverFindMany): SQL[] => {
    const table = mapped(args)
    const { sortBy } = args
    const id = asc(table.column(idName(args)))
    if (!sortBy) return args.limit === undefined && args.offset === undefined ? [] : [id]
    const first = (sortBy.direction === 'desc' ? desc : asc)(table.column(sortBy.field))
    return sortBy.field === idName(args) ? [first] : [first, id]
  }
  const changed = async (query: Chain, args: DriverQuery): Promise<number> => {
    if (provider !== 'mysql')
      return ((await query.returning({ id: mapped(args).column(idName(args)) })) as Row[]).length
    return mysqlChanges(await query)
  }

  const driver: AdapterDriver = {
    async create(args) {
      const table = mapped(args)
      const insert = db.insert(table.table).values(table.toProperties(args.data))
      if (provider !== 'mysql') return (await rows(insert.returning(), table))[0] ?? args.data
      // MySQL can't return rows, so the row is read back by the id it was given or got.
      let id = args.data[idName(args)]
      if (id === undefined) id = Object.values(((await insert.$returningId()) as Row[])[0] ?? {})[0]
      else await insert
      return (await byId(args, id)) ?? args.data
    },
    async findOne(args) {
      const table = mapped(args)
      const query = db.select().from(table.table).where(whereOf(args)).limit(1)
      return (await rows(query, table))[0] ?? null
    },
    async findMany(args: DriverFindMany) {
      const table = mapped(args)
      const order = orderOf(args)
      const matching = db.select().from(table.table).where(whereOf(args))
      let query = order.length > 0 ? matching.orderBy(...order) : matching
      const limit = args.limit ?? (args.offset === undefined ? undefined : Number.MAX_SAFE_INTEGER)
      if (limit !== undefined) query = query.limit(limit)
      if (args.offset !== undefined) query = query.offset(args.offset)
      return rows(query, table)
    },
    async update(args) {
      const id = await firstId(args)
      if (id === undefined) return null
      const table = mapped(args)
      const condition = and(eq(table.column(idName(args)), id), whereOf(args))
      if (Object.keys(args.update).length === 0)
        return (
          (await rows(db.select().from(table.table).where(condition).limit(1), table))[0] ?? null
        )
      const query = db.update(table.table).set(table.toProperties(args.update)).where(condition)
      if (provider !== 'mysql') return (await rows(query.returning(), table))[0] ?? null
      return (await changed(query, args)) === 0 ? null : byId(args, id)
    },
    async updateMany(args) {
      if (Object.keys(args.update).length === 0) return driver.count(args)
      const table = mapped(args)
      return changed(
        db.update(table.table).set(table.toProperties(args.update)).where(whereOf(args)),
        args,
      )
    },
    increment(args) {
      const table = mapped(args)
      const next = sql`coalesce(${table.column(args.field)}, 0) + ${args.amount}`
      const values = table.toProperties({ ...args.update, [args.field]: next })
      return changed(db.update(table.table).set(values).where(whereOf(args)), args)
    },
    async delete(args) {
      const id = await firstId(args)
      if (id === undefined) return
      const table = mapped(args)
      await db.delete(table.table).where(and(eq(table.column(idName(args)), id), whereOf(args)))
    },
    deleteMany: (args) => changed(db.delete(mapped(args).table).where(whereOf(args)), args),
    async count(args) {
      const query = db.select({ total: count() }).from(mapped(args).table).where(whereOf(args))
      return Number(((await query) as Row[])[0]?.total ?? 0)
    },
    ...(inTransaction
      ? {}
      : (() => {
          const close = closeOf(db)
          return close ? { close } : {}
        })()),
  }
  if (config.transactions && isSyncSqlite(db)) return withSyncTransactions(db, driver)
  if (config.transactions && db.transaction) {
    const start = db.transaction.bind(db)
    return { ...driver, transaction: (run) => start((tx) => run(drizzleDriver(tx, config, true))) }
  }
  return driver
}
