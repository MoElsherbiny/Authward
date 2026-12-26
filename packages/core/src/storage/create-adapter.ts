import { AuthwardError } from '../domain/errors'
import type { TableDefinition } from '../domain/tables'
import type { Adapter, AdapterSetup, Row, SortBy, Where } from './adapter'
import { type AdapterCapabilities, createValueConverter } from './convert-values'
import { isUniqueViolation } from './unique-violation'

/** The arguments every driver call gets: the table and converted where clauses. */
export interface DriverQuery {
  readonly table: TableDefinition
  readonly where: readonly Where[]
}

/** Arguments for `findMany` in a driver. */
export interface DriverFindMany extends DriverQuery {
  readonly limit?: number
  readonly offset?: number
  readonly sortBy?: SortBy
}

/**
 * The low-level part of an adapter. Values are already converted for the database
 * and every table and column name is checked, so a driver only builds queries.
 */
export interface AdapterDriver {
  create(args: { readonly table: TableDefinition; readonly data: Row }): Promise<Row>
  findOne(args: DriverQuery): Promise<Row | null>
  findMany(args: DriverFindMany): Promise<Row[]>
  /** Updates the first match and returns it as it is now. */
  update(args: DriverQuery & { readonly update: Row }): Promise<Row | null>
  updateMany(args: DriverQuery & { readonly update: Row }): Promise<number>
  /** Deletes the first match. */
  delete(args: DriverQuery): Promise<void>
  deleteMany(args: DriverQuery): Promise<number>
  count(args: DriverQuery): Promise<number>
  /** Adds to a number column in one atomic statement. See `Adapter.increment`. */
  increment?(
    args: DriverQuery & { readonly field: string; readonly amount: number; readonly update: Row },
  ): Promise<number>
  /** Runs work atomically. Leave it out when the database has no transactions. */
  transaction?<R>(run: (driver: AdapterDriver) => Promise<R>): Promise<R>
  /** Releases underlying database connections/pools when the process exits. */
  close?(): Promise<void>
}

/** Everything `createAdapter` needs. */
export interface CreateAdapterConfig {
  /** A short name such as `kysely`, used in logs. */
  readonly id: string
  /** What the driver stores without help. */
  readonly capabilities?: AdapterCapabilities
  /** Builds the driver once the tables are known. */
  readonly driver: (setup: AdapterSetup) => AdapterDriver
  /** Says whether an error is a unique violation, so it becomes `CONFLICT`. The default knows the common databases. */
  readonly isUniqueViolation?: (error: unknown) => boolean
}

function notReady(id: string): AuthwardError {
  return new AuthwardError('INTERNAL_ERROR', {
    message: `The ${id} adapter is not set up. Pass it to createAuth, or call setup() in tests.`,
  })
}

/**
 * Builds a full adapter from a small driver. It checks table and column names,
 * converts values both ways, turns unique violations into `CONFLICT` and returns ids as
 * strings when the database makes them. Community adapters should start here.
 * @example
 * export const myAdapter = (db: MyDb): Adapter =>
 *   createAdapter({ id: 'my-db', driver: () => ({ create: ..., findOne: ... }) })
 */
export function createAdapter(config: CreateAdapterConfig): Adapter {
  let state: { tables: Map<string, TableDefinition>; driver: AdapterDriver } | undefined
  let convert = createValueConverter(config.capabilities ?? {}, false)
  let serialIds = false

  const guard = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work()
    } catch (error) {
      if ((config.isUniqueViolation ?? isUniqueViolation)(error))
        throw new AuthwardError('CONFLICT', { cause: error })
      throw error
    }
  }
  const tableOf = (model: string): TableDefinition => {
    if (!state) throw notReady(config.id)
    const table = state.tables.get(model)
    if (!table) throw new AuthwardError('INTERNAL_ERROR', { message: `Unknown table "${model}".` })
    return table
  }

  /** `increment` exists on the adapter only when the driver has it. */
  const attachIncrement = (adapter: Adapter, current: () => AdapterDriver): void => {
    const run = current().increment
    if (!run) return
    adapter.increment = ({ model, where, field, amount, update = {} }) =>
      guard(async () => {
        const table = tableOf(model)
        return run.call(current(), {
          table,
          where: convert.where(table, where),
          field,
          amount,
          update: convert.input(table, update),
        })
      })
  }

  const wrap = (current: () => AdapterDriver): Adapter => {
    const query = (model: string, where: readonly Where[] | undefined): DriverQuery => {
      const table = tableOf(model)
      return { table, where: convert.where(table, where) }
    }
    const read = (table: TableDefinition, row: Row | null): Row | null =>
      row ? convert.output(table, row) : null
    const adapter: Adapter = {
      id: config.id,
      setup(setup) {
        serialIds = setup.ids === 'serial'
        convert = createValueConverter(config.capabilities ?? {}, serialIds)
        const tables = new Map(setup.tables.map((table) => [table.name, table]))
        const created = config.driver(setup)
        state = { tables, driver: created }
        attachIncrement(adapter, () => created)
        if (created.transaction) {
          const runTx = created.transaction.bind(created)
          adapter.transaction = <R>(run: (tx: Adapter) => Promise<R>): Promise<R> =>
            runTx((txDriver) => {
              const txAdapter = wrap(() => txDriver)
              attachIncrement(txAdapter, () => txDriver)
              txAdapter.transaction = (inner) => inner(txAdapter)
              return run(txAdapter)
            })
        } else {
          delete adapter.transaction
        }
        const close = created.close?.bind(created)
        if (close) adapter.close = close
        else delete adapter.close
      },
      create: ({ model, data }) =>
        guard(async () => {
          const table = tableOf(model)
          const id = table.columns[0]?.name ?? 'id'
          // With string ids, a row always gets one, even when the caller left it out.
          const withId =
            serialIds || data[id] !== undefined ? data : { ...data, [id]: crypto.randomUUID() }
          const row = await current().create({ table, data: convert.input(table, withId) })
          return convert.output(table, row)
        }),
      findOne: async ({ model, where }) => {
        const args = query(model, where)
        return read(args.table, await current().findOne(args))
      },
      findMany: async ({ model, where, limit, offset, sortBy }) => {
        const args = query(model, where)
        const rows = await current().findMany({
          ...args,
          ...(limit === undefined ? {} : { limit }),
          ...(offset === undefined ? {} : { offset }),
          ...(sortBy ? { sortBy: convert.sortBy(args.table, sortBy) } : {}),
        })
        return rows.map((row) => convert.output(args.table, row))
      },
      update: ({ model, where, update }) =>
        guard(async () => {
          const args = query(model, where)
          const row = await current().update({ ...args, update: convert.input(args.table, update) })
          return read(args.table, row)
        }),
      updateMany: ({ model, where, update }) =>
        guard(async () => {
          const args = query(model, where)
          return current().updateMany({ ...args, update: convert.input(args.table, update) })
        }),
      delete: async ({ model, where }) => current().delete(query(model, where)),
      deleteMany: async ({ model, where }) => current().deleteMany(query(model, where)),
      count: async ({ model, where }) => current().count(query(model, where)),
    }
    return adapter
  }

  const driver = (): AdapterDriver => {
    if (!state) throw notReady(config.id)
    return state.driver
  }
  return wrap(driver)
}
