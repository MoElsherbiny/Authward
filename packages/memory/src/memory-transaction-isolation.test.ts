import { describe, expect, it } from 'vitest'
import { memoryAdapter } from './memory-adapter'

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('memoryAdapter transaction isolation (Low #9)', () => {
  it('serializes non-transactional writes so a transaction rollback does not wipe them out', async () => {
    const adapter = memoryAdapter()
    let releaseEntered!: () => void
    const entered = new Promise<void>((resolve) => {
      releaseEntered = resolve
    })

    const failingTx = adapter.transaction?.(async (tx) => {
      await tx.create({ model: 'user', data: { id: 'tx-row' } })
      releaseEntered()
      await delay(20)
      throw new Error('rollback')
    })
    await entered
    const outsideWrite = adapter.create({ model: 'user', data: { id: 'outside-row' } })

    await expect(failingTx).rejects.toThrow('rollback')
    await outsideWrite

    expect(adapter.dump().user?.map((row) => row.id)).toEqual(['outside-row'])
  })

  it('prevents non-transactional reads from seeing uncommitted transaction writes', async () => {
    const adapter = memoryAdapter()
    let releaseEntered!: () => void
    const entered = new Promise<void>((resolve) => {
      releaseEntered = resolve
    })

    const failingTx = adapter.transaction?.(async (tx) => {
      await tx.create({ model: 'user', data: { id: 'uncommitted' } })
      releaseEntered()
      await delay(20)
      throw new Error('rollback')
    })
    await entered
    const outsideRead = adapter.findOne({
      model: 'user',
      where: [{ field: 'id', value: 'uncommitted' }],
    })

    await expect(failingTx).rejects.toThrow('rollback')
    expect(await outsideRead).toBeNull()
  })

  it('allows tx operations and nested transactions without deadlocking', async () => {
    const adapter = memoryAdapter()

    await adapter.transaction?.(async (tx) => {
      await tx.create({ model: 'user', data: { id: 'outer' } })
      await expect(
        tx.transaction?.(async (inner) => {
          await inner.create({ model: 'user', data: { id: 'inner-rolled-back' } })
          throw new Error('inner-fail')
        }),
      ).rejects.toThrow('inner-fail')
      const found = await tx.findMany({ model: 'user' })
      expect(found.map((row) => row.id)).toEqual(['outer'])
    })

    expect(adapter.dump().user?.map((row) => row.id)).toEqual(['outer'])
  })
})
