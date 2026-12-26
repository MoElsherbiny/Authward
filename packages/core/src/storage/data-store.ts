import { AuthwardError } from '../domain/errors'
import type { SchemaDescription } from '../domain/schema'
import type { DatabaseHooks, WriteHooks } from '../services/hooks'
import type { Adapter, FindManyArgs, Row, Where } from './adapter'
import { createFieldMap, type FieldMap } from './field-map'
import { incrementByCas } from './increment'

/** Settings the data store needs. */
export interface DataStoreOptions {
  readonly adapter: Adapter
  readonly schema: SchemaDescription
  readonly hooks?: DatabaseHooks
  readonly generateId: (() => string) | undefined
  readonly now: () => Date
}

/**
 * Model-aware access to the database. Endpoints use this, never the adapter directly:
 * it maps logical models to table names, fills ids and timestamps, and runs database hooks.
 */
export interface DataStore {
  /** Creates a row. Returns `null` when a `create.before` hook cancelled it. */
  create<T extends Row>(model: string, data: Row): Promise<T | null>
  findOne<T extends Row>(model: string, where: readonly Where[]): Promise<T | null>
  findMany<T extends Row>(model: string, args?: Omit<FindManyArgs, 'model'>): Promise<T[]>
  /** Updates the first match. Returns `null` when nothing matched or a hook cancelled it. */
  update<T extends Row>(model: string, where: readonly Where[], update: Row): Promise<T | null>
  updateMany(model: string, where: readonly Where[], update: Row): Promise<number>
  /** Deletes the first match. Returns false when nothing matched or a hook cancelled it. */
  delete(model: string, where: readonly Where[]): Promise<boolean>
  deleteMany(model: string, where: readonly Where[]): Promise<number>
  count(model: string, where?: readonly Where[]): Promise<number>
  /**
   * Adds to a number field of every match without losing parallel counts, and sets `update`
   * with it. @returns how many rows changed
   */
  increment(
    model: string,
    where: readonly Where[],
    field: string,
    amount: number,
    update?: Row,
  ): Promise<number>
  /** Runs work atomically when the adapter supports it, and in order otherwise. */
  transaction<R>(run: (store: DataStore) => Promise<R>): Promise<R>
}

async function runBefore(
  hooks: WriteHooks | undefined,
  data: Row,
  store: DataStore,
): Promise<Row | null> {
  if (!hooks?.before) return data
  const result = await hooks.before(data, { store })
  if (result === false) return null
  return result ?? data
}

/** Creates a data store over an adapter. */
export function createDataStore(options: DataStoreOptions): DataStore {
  return build(options.adapter, options)
}

interface ModelAccess {
  readonly table: string
  readonly map: FieldMap
  readonly hasCreatedAt: boolean
  readonly hasUpdatedAt: boolean
}

function modelAccess(schema: SchemaDescription): (model: string) => ModelAccess {
  const cache = new Map<string, ModelAccess>()
  return (model) => {
    const cached = cache.get(model)
    if (cached) return cached
    const definition = schema[model]
    if (!definition)
      throw new AuthwardError('INTERNAL_ERROR', { message: `Unknown model "${model}".` })
    const access: ModelAccess = {
      table: definition.modelName,
      map: createFieldMap(definition),
      hasCreatedAt: 'createdAt' in definition.fields,
      hasUpdatedAt: 'updatedAt' in definition.fields,
    }
    cache.set(model, access)
    return access
  }
}

/** Work to do after the commit, with the store to do it with. */
type Later = (store: DataStore) => Promise<void>

/** @param later inside a transaction, where `after` hooks wait for the commit */
function build(adapter: Adapter, options: DataStoreOptions, later?: Later[]): DataStore {
  const access = modelAccess(options.schema)
  const hooksFor = (model: string) => options.hooks?.[model]
  const out = <T>(map: FieldMap, row: Row | null): T | null =>
    (row ? map.toFields(row) : null) as T | null

  const runAfter = async (hooks: WriteHooks | undefined, row: Row): Promise<void> => {
    if (!hooks?.after) return
    const run: Later = async (current) => hooks.after?.(row, { store: current })
    if (later) later.push(run)
    else await run(store)
  }

  const store: DataStore = {
    async create<T extends Row>(model: string, data: Row): Promise<T | null> {
      const { table, map, hasCreatedAt, hasUpdatedAt } = access(model)
      const now = options.now()
      const id = options.generateId?.()
      const base: Row = map.withDefaults({
        ...(id === undefined ? {} : { id }),
        ...(hasCreatedAt ? { createdAt: now } : {}),
        ...(hasUpdatedAt ? { updatedAt: now } : {}),
        ...data,
      })
      const prepared = await runBefore(hooksFor(model)?.create, base, store)
      if (!prepared) return null
      const created = await adapter.create({ model: table, data: map.toColumns(prepared) })
      const row = map.toFields(created)
      await runAfter(hooksFor(model)?.create, row)
      return row as T
    },
    async findOne<T extends Row>(model: string, where: readonly Where[]): Promise<T | null> {
      const { table, map } = access(model)
      return out<T>(map, await adapter.findOne({ model: table, where: map.where(where) }))
    },
    async findMany<T extends Row>(
      model: string,
      args: Omit<FindManyArgs, 'model'> = {},
    ): Promise<T[]> {
      const { table, map } = access(model)
      const rows = await adapter.findMany({
        ...args,
        model: table,
        ...(args.where ? { where: map.where(args.where) } : {}),
        ...(args.sortBy ? { sortBy: map.sortBy(args.sortBy) } : {}),
      })
      return rows.map((row) => map.toFields(row) as T)
    },
    async update<T extends Row>(
      model: string,
      where: readonly Where[],
      update: Row,
    ): Promise<T | null> {
      const { table, map, hasUpdatedAt } = access(model)
      const data = { ...update, ...(hasUpdatedAt ? { updatedAt: options.now() } : {}) }
      const prepared = await runBefore(hooksFor(model)?.update, data, store)
      if (!prepared) return null
      const row = out<T>(
        map,
        await adapter.update({
          model: table,
          where: map.where(where),
          update: map.toColumns(prepared),
        }),
      )
      if (row) await runAfter(hooksFor(model)?.update, row)
      return row
    },
    async updateMany(model: string, where: readonly Where[], update: Row): Promise<number> {
      const { table, map, hasUpdatedAt } = access(model)
      return adapter.updateMany({
        model: table,
        where: map.where(where),
        update: map.toColumns({
          ...update,
          ...(hasUpdatedAt ? { updatedAt: options.now() } : {}),
        }),
      })
    },
    async delete(model: string, where: readonly Where[]): Promise<boolean> {
      const { table, map } = access(model)
      const hooks = hooksFor(model)?.delete
      const columns = map.where(where)
      if (!hooks || (!hooks.before && !hooks.after))
        return (await adapter.deleteMany({ model: table, where: columns })) > 0
      const existing = out<Row>(map, await adapter.findOne({ model: table, where: columns }))
      if (!existing) return false
      if (hooks.before && (await hooks.before(existing, { store })) === false) return false
      await adapter.delete({ model: table, where: columns })
      await runAfter(hooks, existing)
      return true
    },
    async deleteMany(model: string, where: readonly Where[]): Promise<number> {
      const { table, map } = access(model)
      return adapter.deleteMany({ model: table, where: map.where(where) })
    },
    async count(model: string, where?: readonly Where[]): Promise<number> {
      const { table, map } = access(model)
      return adapter.count({ model: table, ...(where ? { where: map.where(where) } : {}) })
    },
    async transaction<R>(run: (inner: DataStore) => Promise<R>): Promise<R> {
      if (!adapter.transaction) return run(store)
      if (later) return adapter.transaction((tx) => run(build(tx, options, later)))
      const queue: Later[] = []
      const result = await adapter.transaction((tx) => {
        queue.length = 0 // An adapter may run the work again after a serialization failure.
        return run(build(tx, options, queue))
      })
      for (const work of queue) await work(store)
      return result
    },
    async increment(model, where, field, amount, update = {}): Promise<number> {
      const { table, map, hasUpdatedAt } = access(model)
      const data = { ...update, ...(hasUpdatedAt ? { updatedAt: options.now() } : {}) }
      if (!adapter.increment) return incrementByCas(store, model, where, field, amount, update)
      return adapter.increment({
        model: table,
        where: map.where(where),
        field: map.column(field),
        amount,
        update: map.toColumns(data),
      })
    },
  }
  return store
}
