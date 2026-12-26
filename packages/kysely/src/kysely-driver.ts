import type {
  AdapterDriver,
  DriverFindMany,
  DriverQuery,
  Row,
  TableDefinition,
} from '@authward/core'
import { type SelectQueryBuilder, sql } from 'kysely'
import type { AnyKysely, KyselyDatabaseType, LooseDatabase } from './database-type'
import { utcColumns, utcRow, utcWhere } from './mysql-dates'
import { buildWhere } from './where'

// biome-ignore lint/complexity/noBannedTypes: Kysely uses {} for "no columns selected yet".
type AnySelect = SelectQueryBuilder<LooseDatabase, string, {}>
type RowSelect = SelectQueryBuilder<LooseDatabase, string, Row>

const idOf = (table: TableDefinition): string => table.columns[0]?.name ?? 'id'

function filtered<Q extends { where: (expression: never) => Q }>(
  query: Q,
  where: DriverQuery['where'],
  type: KyselyDatabaseType,
): Q {
  const condition = buildWhere(where, type)
  return condition ? query.where(condition as never) : query
}

/** Sorts, with the id last, so rows that tie keep one order from page to page. */
function sorted(query: RowSelect, { sortBy, table, limit, offset }: DriverFindMany): RowSelect {
  const id = idOf(table)
  // The table name keeps MySQL from sorting by the text a date is read as.
  const column = (name: string) => sql.ref(`${table.name}.${name}`)
  if (!sortBy)
    return limit === undefined && offset === undefined ? query : query.orderBy(column(id))
  const first = query.orderBy(column(sortBy.field), sortBy.direction)
  return sortBy.field === id ? first : first.orderBy(column(id))
}

function page(query: RowSelect, type: KyselyDatabaseType, args: DriverFindMany): RowSelect {
  const { limit, offset } = args
  const ordered = sorted(query, args)
  if (type === 'mssql') {
    if (limit === undefined && offset === undefined) return ordered
    // SQL Server pages with OFFSET and FETCH, which need the ORDER BY.
    const skipped = ordered.offset(offset ?? 0)
    return limit === undefined ? skipped : skipped.fetch(limit)
  }
  // MySQL and SQLite only accept OFFSET after a LIMIT.
  const max =
    limit ?? (offset === undefined || type === 'postgres' ? undefined : Number.MAX_SAFE_INTEGER)
  const limited = max === undefined ? ordered : ordered.limit(max)
  return offset === undefined ? limited : limited.offset(offset)
}

/** An Authward driver that runs every query through Kysely, as bound parameters. */
export function kyselyDriver(
  db: AnyKysely,
  type: KyselyDatabaseType,
  inTransaction = false,
): AdapterDriver {
  const driver = queries(db, type, inTransaction)
  if (type !== 'mysql') return driver
  const utc = <T extends DriverQuery>(args: T): T => ({ ...args, where: utcWhere(args.where) })
  return {
    ...driver,
    create: ({ table, data }) => driver.create({ table, data: utcRow(data) }),
    findOne: (args) => driver.findOne(utc(args)),
    findMany: (args) => driver.findMany(utc(args)),
    update: (args) => driver.update({ ...utc(args), update: utcRow(args.update) }),
    updateMany: (args) => driver.updateMany({ ...utc(args), update: utcRow(args.update) }),
    increment: (args) => driver.increment({ ...utc(args), update: utcRow(args.update) }),
    delete: (args) => driver.delete(utc(args)),
    deleteMany: (args) => driver.deleteMany(utc(args)),
    count: (args) => driver.count(utc(args)),
  }
}

function queries(
  db: AnyKysely,
  type: KyselyDatabaseType,
  inTransaction: boolean,
): AdapterDriver & Required<Pick<AdapterDriver, 'increment'>> {
  const select = (table: TableDefinition): AnySelect => db.selectFrom(table.name)
  const rowsOf = (table: TableDefinition): RowSelect =>
    (type === 'mysql'
      ? select(table).select(utcColumns(table) as never)
      : select(table).selectAll()) as RowSelect
  const byId = async (table: TableDefinition, id: unknown): Promise<Row | null> =>
    ((await rowsOf(table)
      .where(sql.ref(idOf(table)), '=', id)
      .executeTakeFirst()) as Row | undefined) ?? null
  const one = (query: RowSelect): Promise<Row | null> =>
    (
      (type === 'mssql' ? query.top(1) : query.limit(1)).executeTakeFirst() as Promise<
        Row | undefined
      >
    ).then((row) => row ?? null)
  const firstId = async ({ table, where }: DriverQuery): Promise<unknown> => {
    const base = select(table).select(sql.ref(idOf(table)).as('id'))
    const query = type === 'mssql' ? base.top(1) : base.limit(1)
    const row = (await filtered(query, where, type).executeTakeFirst()) as Row | undefined
    return row?.id
  }

  return {
    async create({ table, data }) {
      const insert = db.insertInto(table.name).values(data)
      if (type === 'postgres' || type === 'sqlite')
        return (await insert.returningAll().executeTakeFirstOrThrow()) as Row
      if (type === 'mssql')
        return (await insert.outputAll('inserted').executeTakeFirstOrThrow()) as Row
      const result = await insert.executeTakeFirstOrThrow()
      const id = data[idOf(table)] ?? Number(result.insertId)
      return (await byId(table, id)) ?? { ...data, [idOf(table)]: id }
    },
    findOne: ({ table, where }) => one(filtered(rowsOf(table), where, type)),
    async findMany(args) {
      const query = filtered(rowsOf(args.table), args.where, type)
      return (await page(query, type, args).execute()) as Row[]
    },
    async update(args) {
      const id = await firstId(args)
      if (id === undefined) return null
      const idCol = idOf(args.table)
      if (Object.keys(args.update).length === 0)
        return one(filtered(rowsOf(args.table).where(sql.ref(idCol), '=', id), args.where, type))
      const query = filtered(
        db.updateTable(args.table.name).set(args.update).where(sql.ref(idCol), '=', id),
        args.where,
        type,
      )
      if (type === 'postgres' || type === 'sqlite')
        return ((await query.returningAll().executeTakeFirst()) as Row | undefined) ?? null
      if (type === 'mssql')
        return ((await query.outputAll('inserted').executeTakeFirst()) as Row | undefined) ?? null
      return Number((await query.executeTakeFirst()).numUpdatedRows) === 0
        ? null
        : byId(args.table, id)
    },
    async updateMany({ table, where, update }) {
      if (Object.keys(update).length === 0) return this.count({ table, where })
      const result = await filtered(
        db.updateTable(table.name).set(update),
        where,
        type,
      ).executeTakeFirst()
      return Number(result.numUpdatedRows)
    },
    async increment({ table, where, field, amount, update }) {
      const next = sql`coalesce(${sql.ref(field)}, 0) + ${amount}`
      const query = db.updateTable(table.name).set({ ...update, [field]: next })
      return Number((await filtered(query, where, type).executeTakeFirst()).numUpdatedRows)
    },
    async delete(args) {
      const id = await firstId(args)
      if (id === undefined) return
      await filtered(
        db.deleteFrom(args.table.name).where(sql.ref(idOf(args.table)), '=', id),
        args.where,
        type,
      ).execute()
    },
    async deleteMany({ table, where }) {
      const result = await filtered(db.deleteFrom(table.name), where, type).executeTakeFirst()
      return Number(result.numDeletedRows)
    },
    async count({ table, where }) {
      const query = select(table).select(sql<number>`count(*)`.as('count'))
      const row = (await filtered(query, where, type).executeTakeFirst()) as Row | undefined
      return Number(row?.count ?? 0)
    },
    transaction: (run) => db.transaction().execute((trx) => run(kyselyDriver(trx, type, true))),
    ...(!inTransaction && typeof db.destroy === 'function' ? { close: () => db.destroy() } : {}),
  }
}
