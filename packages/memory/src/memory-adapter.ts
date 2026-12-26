import {
  type Adapter,
  type AdapterSetup,
  AuthwardError,
  type FindManyArgs,
  type Row,
  tableKeys,
  type Where,
} from '@authward/core'
import { compareRows, matchesWhere } from './where'

/** The tables a memory adapter keeps, keyed by table name. */
export type MemoryTables = Record<string, Row[]>

/** Settings for the memory adapter. */
export interface MemoryAdapterOptions {
  /** Start with these rows, for example in tests. They are copied, never shared. */
  readonly initial?: MemoryTables
}

/** A memory adapter, with a way to read every row for tests and debugging. */
export interface MemoryAdapter extends Adapter {
  /** A copy of every table. */
  dump(): MemoryTables
}

const copy = <T>(value: T): T => structuredClone(value)

/**
 * An adapter that keeps data in memory. Use it for tests, demos and prototypes:
 * data is lost when the process stops, and it is not shared between processes.
 * Rows are copied in and out, so callers can never change stored data by accident.
 * @example
 * const auth = createAuth({ database: memoryAdapter() })
 */
export function memoryAdapter(options: MemoryAdapterOptions = {}): MemoryAdapter {
  let tables: MemoryTables = copy(options.initial ?? {})
  let schema: Map<string, Set<string>> | undefined
  let idColumn = new Map<string, string>()
  let unique = new Map<string, (readonly string[])[]>()
  let serial = false
  let nextId = 1
  const rows = (model: string): Row[] => {
    tables[model] ??= []
    return tables[model]
  }
  const tableColumns = (model: string): Set<string> | undefined => {
    if (!schema) return undefined
    const columns = schema.get(model)
    if (!columns)
      throw new AuthwardError('INTERNAL_ERROR', { message: `Unknown table "${model}".` })
    return columns
  }
  const checkColumn = (model: string, columns: Set<string> | undefined, name: string): void => {
    if (columns && !columns.has(name))
      throw new AuthwardError('INTERNAL_ERROR', {
        message: `The table "${model}" has no column "${name}".`,
      })
  }
  const checkRow = (model: string, columns: Set<string> | undefined, data: Row): void => {
    if (!columns) return
    for (const [name, value] of Object.entries(data)) {
      if (value !== undefined) checkColumn(model, columns, name)
    }
  }
  const checkWhere = (
    model: string,
    columns: Set<string> | undefined,
    where: readonly Where[] | undefined,
  ): void => {
    if (!columns || !where) return
    for (const clause of where) checkColumn(model, columns, clause.field)
  }
  const apply = (row: Row, patch: Row): void => {
    for (const [key, value] of Object.entries(copy(patch))) {
      if (value !== undefined) row[key] = value
    }
  }
  const select = (model: string, where: readonly Where[] | undefined): Row[] =>
    rows(model).filter((row) => matchesWhere(row, where))

  // Unique columns come from setup. Without setup, only ids are kept unique. As in SQL, a key
  // with an empty column clashes with nothing.
  const assertUnique = (model: string, row: Row, except?: Row): void => {
    const id = idColumn.get(model) ?? 'id'
    for (const columns of [[id], ...(unique.get(model) ?? [])]) {
      if (columns.some((column) => row[column] === undefined || row[column] === null)) continue
      const same = columns.map((field) => ({ field, value: row[field] }))
      if (rows(model).some((other) => other !== except && matchesWhere(other, same)))
        throw new AuthwardError('CONFLICT', { message: `"${columns.join(', ')}" is taken.` })
    }
  }
  const byId = (model: string, a: Row, b: Row): number => {
    const id = idColumn.get(model) ?? 'id'
    return serial ? Number(a[id]) - Number(b[id]) : compareRows(a, b, id)
  }
  const newId = (): string => (serial ? String(nextId++) : crypto.randomUUID())

  let queue: Promise<unknown> = Promise.resolve()
  const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work)
    queue = result.catch(() => undefined)
    return result
  }

  /** Works on the live tables and restores a snapshot if anything fails. */
  const atomically = async <R>(run: (tx: Adapter) => Promise<R>): Promise<R> => {
    const snapshot = copy(tables)
    try {
      return await run({ ...raw, transaction: atomically })
    } catch (error) {
      tables = snapshot
      throw error
    }
  }

  const setup = (config: AdapterSetup): void => {
    serial = config.ids === 'serial'
    schema = new Map(config.tables.map((t) => [t.name, new Set(t.columns.map((c) => c.name))]))
    idColumn = new Map(config.tables.map((t) => [t.name, t.columns[0]?.name ?? 'id']))
    unique = new Map(
      config.tables.map((t) => [
        t.name,
        tableKeys(t)
          .filter((key) => key.unique)
          .map((key) => key.columns),
      ]),
    )
  }

  const raw: Adapter & Required<Pick<Adapter, 'increment'>> = {
    id: 'memory',
    setup,
    async create({ model, data }) {
      const columns = tableColumns(model)
      checkRow(model, columns, data)
      const idCol = idColumn.get(model) ?? 'id'
      const row: Row = { ...copy(data), [idCol]: data[idCol] ?? newId() }
      assertUnique(model, row)
      rows(model).push(row)
      return copy(row)
    },
    async findOne({ model, where }) {
      const columns = tableColumns(model)
      checkWhere(model, columns, where)
      const row = rows(model).find((candidate) => matchesWhere(candidate, where))
      return row ? copy(row) : null
    },
    async findMany({ model, where, limit, offset = 0, sortBy }: FindManyArgs) {
      const columns = tableColumns(model)
      checkWhere(model, columns, where)
      if (sortBy) checkColumn(model, columns, sortBy.field)
      let found = select(model, where)
      if (sortBy) {
        const direction = sortBy.direction === 'desc' ? -1 : 1
        const compare = (a: Row, b: Row): number =>
          sortBy.field === idColumn.get(model) ? byId(model, a, b) : compareRows(a, b, sortBy.field)
        found = [...found].sort((a, b) => compare(a, b) * direction || byId(model, a, b))
      } else if (limit !== undefined || offset > 0) {
        found = [...found].sort((a, b) => byId(model, a, b))
      }
      const end = limit === undefined ? undefined : offset + limit
      return found.slice(offset, end).map(copy)
    },
    async update({ model, where, update }) {
      const columns = tableColumns(model)
      checkWhere(model, columns, where)
      checkRow(model, columns, update)
      const row = rows(model).find((candidate) => matchesWhere(candidate, where))
      if (!row) return null
      assertUnique(model, { ...row, ...update }, row)
      apply(row, update)
      return copy(row)
    },
    async updateMany({ model, where, update }) {
      const columns = tableColumns(model)
      checkWhere(model, columns, where)
      checkRow(model, columns, update)
      const found = select(model, where)
      const before = found.map(copy)
      try {
        for (const row of found) {
          assertUnique(model, { ...row, ...update }, row)
          apply(row, update)
        }
      } catch (error) {
        // Two of the matches can clash with each other, once the first has changed.
        for (const [index, row] of found.entries()) {
          for (const key of Object.keys(row)) delete row[key]
          Object.assign(row, before[index])
        }
        throw error
      }
      return found.length
    },
    async increment({ model, where, field, amount, update = {} }) {
      const columns = tableColumns(model)
      checkWhere(model, columns, where)
      checkRow(model, columns, { ...update, [field]: amount })
      const found = select(model, where)
      for (const row of found) apply(row, { ...update, [field]: Number(row[field] ?? 0) + amount })
      return found.length
    },
    async delete({ model, where }) {
      const columns = tableColumns(model)
      checkWhere(model, columns, where)
      const list = rows(model)
      const index = list.findIndex((candidate) => matchesWhere(candidate, where))
      if (index >= 0) list.splice(index, 1)
    },
    async deleteMany({ model, where }) {
      const columns = tableColumns(model)
      checkWhere(model, columns, where)
      const list = rows(model)
      const kept = list.filter((row) => !matchesWhere(row, where))
      tables[model] = kept
      return list.length - kept.length
    },
    async count({ model, where }) {
      const columns = tableColumns(model)
      checkWhere(model, columns, where)
      return select(model, where).length
    },
  }

  return {
    id: 'memory',
    setup,
    create: (args) => serialized(() => raw.create(args)),
    findOne: (args) => serialized(() => raw.findOne(args)),
    findMany: (args) => serialized(() => raw.findMany(args)),
    update: (args) => serialized(() => raw.update(args)),
    updateMany: (args) => serialized(() => raw.updateMany(args)),
    increment: (args) => serialized(() => raw.increment(args)),
    delete: (args) => serialized(() => raw.delete(args)),
    deleteMany: (args) => serialized(() => raw.deleteMany(args)),
    count: (args) => serialized(() => raw.count(args)),
    transaction: (run) => serialized(() => atomically(run)),
    dump: () => copy(tables),
  }
}
