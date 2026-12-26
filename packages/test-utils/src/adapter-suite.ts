import type { Adapter, AdapterSetup } from '@authward/core'
import { afterAll, beforeAll, beforeEach, describe } from 'vitest'
import { contractCases } from './suite-contract'
import { crudCases } from './suite-crud'
import { queryCases } from './suite-queries'
import { suiteSetup, suiteTables } from './suite-schema'
import { transactionCases } from './suite-transactions'

/** Settings for {@link runAdapterSuite}. */
export interface AdapterSuiteOptions {
  /** Shown in the test names, for example `kysely (postgres)`. */
  readonly name: string
  /**
   * Makes the adapter. The database must hold the tables in `setup.tables`, empty or
   * not; the suite clears them before every test. The suite calls `adapter.setup`.
   */
  readonly make: (setup: AdapterSetup) => Adapter | Promise<Adapter>
  /** `serial` when the database makes ids. Default `string`. */
  readonly ids?: AdapterSetup['ids']
  /** Closes connections after the suite. */
  readonly close?: () => void | Promise<void>
  /** Clears the tables. By default the suite calls `deleteMany` on every table. */
  readonly reset?: (adapter: Adapter) => void | Promise<void>
  /**
   * `false` for databases without transactions, such as Cloudflare D1. The suite then
   * checks only that work in `transaction` still runs, not that it rolls back. Default true.
   */
  readonly transactions?: boolean
}

/** What each group of cases receives. */
export interface SuiteContext {
  /** The adapter under test, ready after `beforeAll`. */
  readonly adapter: () => Adapter
  readonly ids: AdapterSetup['ids']
  /** False when the database can't roll back. */
  readonly transactions: boolean
}

async function clearTables(adapter: Adapter): Promise<void> {
  // Children first, so foreign keys never block a delete.
  for (const table of [...suiteTables].reverse())
    await adapter.deleteMany({ model: table.name, where: [] })
}

/**
 * Runs the shared adapter tests: create, find, update and delete, every where
 * operator, exact text matching, sorting and paging, unique columns and pairs, atomic counts
 * and transactions. Every adapter,
 * first-party or community, must pass it.
 * @example
 * runAdapterSuite({ name: 'memory', make: () => memoryAdapter() })
 */
export function runAdapterSuite(options: AdapterSuiteOptions): void {
  const ids = options.ids ?? 'string'
  let current: Adapter | undefined
  const context: SuiteContext = {
    ids,
    transactions: options.transactions ?? true,
    adapter: () => {
      if (!current) throw new TypeError('The adapter suite has not started yet.')
      return current
    },
  }

  describe(`adapter suite: ${options.name}`, () => {
    beforeAll(async () => {
      const setup = suiteSetup(ids)
      current = await options.make(setup)
      current.setup?.(setup)
    })
    beforeEach(async () => {
      const adapter = context.adapter()
      await (options.reset ? options.reset(adapter) : clearTables(adapter))
    })
    afterAll(async () => {
      await options.close?.()
    })

    crudCases(context)
    queryCases(context)
    contractCases(context)
    transactionCases(context)
  })
}
