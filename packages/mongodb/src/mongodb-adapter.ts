import {
  type Adapter,
  type AdapterDriver,
  type AdapterSetup,
  AuthwardError,
  createAdapter,
  type Row,
  type SortBy,
  type TableDefinition,
} from '@authward/core'
import type { ClientSession, Db, Document, MongoClient } from 'mongodb'
import { buildFilter, mongoField } from './filter'
import { ensureIndexes } from './indexes'

/** Settings for {@link mongodbAdapter}. */
export interface MongodbAdapterOptions {
  /**
   * The client the database came from. Pass it to run related writes in a
   * transaction, which needs a replica set or a sharded cluster (Atlas has both).
   */
  readonly client?: MongoClient
  /** Set `false` to manage indexes yourself. Default `true`. */
  readonly createIndexes?: boolean
}

function toRow(document: Document | null): Row | null {
  if (!document) return null
  const { _id, ...rest } = document
  return { id: _id, ...rest }
}

function toDocument(data: Row): Document {
  const { id, ...rest } = data
  return { _id: id, ...rest }
}

/** The id comes last, so documents that tie keep one order from page to page. */
function orderOf(sortBy: SortBy | undefined): Record<string, 1 | -1> {
  const field = sortBy ? mongoField(sortBy.field) : '_id'
  const direction = sortBy?.direction === 'desc' ? -1 : 1
  return field === '_id' ? { _id: direction } : { [field]: direction, _id: 1 }
}

function mongoDriver(
  db: Db,
  ready: () => Promise<void>,
  client: MongoClient | undefined,
  session?: ClientSession,
): AdapterDriver {
  const options = session ? { session } : {}
  const collection = async (table: TableDefinition) => {
    await ready()
    return db.collection(table.name)
  }
  const driver: AdapterDriver = {
    create: async ({ table, data }) => {
      const document = toDocument(data)
      await (await collection(table)).insertOne(document, options)
      return toRow(document) as Row
    },
    findOne: async ({ table, where }) =>
      toRow(await (await collection(table)).findOne(buildFilter(where), options)),
    findMany: async ({ table, where, limit, offset, sortBy }) => {
      if (limit !== undefined && limit <= 0) return []
      let cursor = (await collection(table)).find(buildFilter(where), options)
      if (sortBy || limit !== undefined || offset !== undefined)
        cursor = cursor.sort(orderOf(sortBy))
      if (offset) cursor = cursor.skip(offset)
      if (limit !== undefined) cursor = cursor.limit(limit)
      return (await cursor.toArray()).map((document) => toRow(document) as Row)
    },
    update: async ({ table, where, update }) => {
      const { id: _ignored, ...changes } = update
      if (Object.keys(changes).length === 0)
        return toRow(await (await collection(table)).findOne(buildFilter(where), options))
      const found = await (await collection(table)).findOneAndUpdate(
        buildFilter(where),
        { $set: changes },
        { ...options, returnDocument: 'after' },
      )
      return toRow(found)
    },
    updateMany: async ({ table, where, update }) => {
      const { id: _ignored, ...changes } = update
      if (Object.keys(changes).length === 0)
        return (await collection(table)).countDocuments(buildFilter(where), options)
      const result = await (await collection(table)).updateMany(
        buildFilter(where),
        { $set: changes },
        options,
      )
      return result.matchedCount
    },
    increment: async ({ table, where, field, amount, update }) => {
      const { id: _ignored, ...changes } = update
      // A pipeline, because `$inc` refuses a null. `$literal` keeps text such as `$name` as text.
      const values = Object.entries(changes).map(([name, value]) => [name, { $literal: value }])
      const next = { $add: [{ $ifNull: [`$${field}`, 0] }, amount] }
      const result = await (await collection(table)).updateMany(
        buildFilter(where),
        [{ $set: { ...Object.fromEntries(values), [field]: next } }],
        options,
      )
      return result.matchedCount
    },
    delete: async ({ table, where }) => {
      await (await collection(table)).deleteOne(buildFilter(where), options)
    },
    deleteMany: async ({ table, where }) =>
      (await (await collection(table)).deleteMany(buildFilter(where), options)).deletedCount,
    count: async ({ table, where }) =>
      (await collection(table)).countDocuments(buildFilter(where), options),
  }
  if (!client || session) return driver
  const close = typeof client.close === 'function' ? () => client.close() : undefined
  return {
    ...driver,
    transaction: async (run) => {
      await ready()
      const active = client.startSession()
      try {
        return await active.withTransaction(() => run(mongoDriver(db, ready, client, active)))
      } finally {
        await active.endSession()
      }
    },
    ...(close ? { close } : {}),
  }
}

function serialNotSupported(): AuthwardError {
  return new AuthwardError('INVALID_OPTIONS', {
    message:
      'MongoDB has no ids made by the database. Remove `advanced.generateId: "serial"` and use the default ids.',
  })
}

/**
 * An adapter for MongoDB, using the official driver. Each table is a collection and
 * `id` is stored in `_id`. Every value sits under an operator the adapter chose, so a
 * value can never be read as a query operator.
 * @example
 * const client = new MongoClient(process.env.MONGODB_URL)
 * const auth = createAuth({ database: mongodbAdapter(client.db(), { client }) })
 */
export function mongodbAdapter(db: Db, options: MongodbAdapterOptions = {}): Adapter {
  return createAdapter({
    id: 'mongodb',
    capabilities: { dates: true, booleans: true, json: true },
    driver: (setup: AdapterSetup) => {
      if (setup.ids === 'serial') throw serialNotSupported()
      let indexes: Promise<void> | undefined
      const ready = (): Promise<void> => {
        if (options.createIndexes === false) return Promise.resolve()
        indexes ??= ensureIndexes(db, setup.tables).catch((error: unknown) => {
          indexes = undefined
          throw error
        })
        return indexes
      }
      return mongoDriver(db, ready, options.client)
    },
  })
}
