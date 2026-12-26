import type { TableDefinition } from '../domain/tables'

/** A database row as adapters see it. */
export type Row = Record<string, unknown>

/** Comparison operators every adapter supports. */
export type WhereOperator =
  | 'eq'
  | 'ne'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'in'
  | 'not_in'
  | 'contains'
  | 'starts_with'
  | 'ends_with'

/** One condition. Conditions join with AND unless `connector` is `OR`. */
export interface Where {
  readonly field: string
  readonly value: unknown
  readonly operator?: WhereOperator
  readonly connector?: 'AND' | 'OR'
}

/** Sort order for `findMany`. Rows that tie are ordered by `id`, so pages never overlap. */
export interface SortBy {
  readonly field: string
  readonly direction: 'asc' | 'desc'
}

/** Arguments for `findMany`. */
export interface FindManyArgs {
  readonly model: string
  readonly where?: readonly Where[]
  readonly limit?: number
  readonly offset?: number
  readonly sortBy?: SortBy
}

/** What an adapter learns about the database once, when `createAuth` starts. */
export interface AdapterSetup {
  /** Every table, with database names for tables and columns. */
  readonly tables: readonly TableDefinition[]
  /** `serial` when the database makes ids, which adapters then return as strings. */
  readonly ids: 'string' | 'serial'
}

/**
 * The interface every database adapter implements. It is small on purpose, so
 * community adapters are easy to write. Every adapter must pass the shared suite
 * in `@authward/test-utils`, and must only run parameterized queries.
 */
export interface Adapter {
  /** A short name such as `memory` or `drizzle`, used in logs. */
  readonly id: string
  /** Called once by `createAuth` with the tables and the id strategy. */
  setup?(setup: AdapterSetup): void
  create(args: { readonly model: string; readonly data: Row }): Promise<Row>
  findOne(args: { readonly model: string; readonly where: readonly Where[] }): Promise<Row | null>
  findMany(args: FindManyArgs): Promise<Row[]>
  update(args: {
    readonly model: string
    readonly where: readonly Where[]
    readonly update: Row
  }): Promise<Row | null>
  updateMany(args: {
    readonly model: string
    readonly where: readonly Where[]
    readonly update: Row
  }): Promise<number>
  delete(args: { readonly model: string; readonly where: readonly Where[] }): Promise<void>
  deleteMany(args: { readonly model: string; readonly where: readonly Where[] }): Promise<number>
  count(args: { readonly model: string; readonly where?: readonly Where[] }): Promise<number>
  /**
   * Adds `amount` to a number column of every match in one atomic statement, so parallel
   * calls never lose a count. `update` sets other columns at the same time. Returns the number
   * of rows changed. Without it, Authward retries a compare-and-set.
   */
  increment?(args: {
    readonly model: string
    readonly where: readonly Where[]
    readonly field: string
    readonly amount: number
    readonly update?: Row
  }): Promise<number>
  /** Runs work atomically. Adapters without transactions leave this out. */
  transaction?<R>(run: (adapter: Adapter) => Promise<R>): Promise<R>
  /** Releases underlying database connections/pools, e.g. at the end of a CLI command. */
  close?(): Promise<void>
}
