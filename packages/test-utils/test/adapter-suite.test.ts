import type { AdapterSetup } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { runAdapterSuite, suiteTables } from '../src'
import { tableAdapter } from './fixtures/table-adapter'

// A correct adapter passes every case, with each kind of id.
runAdapterSuite({ name: 'text ids', make: () => tableAdapter() })
runAdapterSuite({ name: 'database ids', ids: 'serial', make: async () => tableAdapter() })

// A driver that has neither transactions nor a counter skips those cases and passes the rest.
runAdapterSuite({
  name: 'no transactions and no counter',
  transactions: false,
  make: () => tableAdapter({ transactions: false, increment: false }),
})

// Plain counts: Vitest clears mocks before each test.
const setups: AdapterSetup[] = []
const calls = { reset: 0, close: 0 }
runAdapterSuite({
  name: 'own reset and close',
  make: (setup) => {
    setups.push(setup)
    return tableAdapter()
  },
  reset: async (adapter) => {
    calls.reset += 1
    for (const { name } of suiteTables) await adapter.deleteMany({ model: name, where: [] })
  },
  close: () => {
    calls.close += 1
  },
})

// In a `describe`, so it runs after the suites above.
describe('what the suite did with the adapter', () => {
  it('made it once with the suite tables, reset it before each case and closed it once', () => {
    // Assert
    expect(setups).toEqual([{ tables: suiteTables, ids: 'string' }])
    expect(calls.reset).toBeGreaterThan(40)
    expect(calls.close).toBe(1)
  })
})
