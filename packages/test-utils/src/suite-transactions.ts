import { expect, it } from 'vitest'
import type { SuiteContext } from './adapter-suite'
import { ITEM, item } from './suite-schema'

/** Transactions, for adapters that have them. */
export function transactionCases({ adapter, transactions }: SuiteContext): void {
  it('commits work done in a transaction', async ({ skip }) => {
    if (!adapter().transaction) return skip('this adapter has no transactions')

    await adapter().transaction?.(async (tx) => {
      await tx.create({ model: ITEM, data: item() })
      await tx.create({ model: ITEM, data: item() })
    })

    expect(await adapter().count({ model: ITEM })).toBe(2)
  })

  it('rolls back every write when the work fails', async ({ skip }) => {
    if (!adapter().transaction || !transactions) return skip('this database has no transactions')
    const failure = new Error('stop')

    const result = adapter().transaction?.(async (tx) => {
      await tx.create({ model: ITEM, data: item() })
      throw failure
    })

    await expect(result).rejects.toBe(failure)
    expect(await adapter().count({ model: ITEM })).toBe(0)
  })

  it('returns the value of the work', async ({ skip }) => {
    if (!adapter().transaction) return skip('this adapter has no transactions')

    const value = await adapter().transaction?.(async (tx) => tx.count({ model: ITEM }))

    expect(value).toBe(0)
  })
}
