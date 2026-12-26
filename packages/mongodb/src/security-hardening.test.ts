import { ITEM, suiteSetup } from '@authward/test-utils'
import { BSON, type Db, type MongoClient } from 'mongodb'
import { describe, expect, it, vi } from 'vitest'
import { buildFilter } from './filter'
import { mongodbAdapter } from './mongodb-adapter'

describe('@authward/mongodb security & lifecycle hardening (Med #15)', () => {
  it('returns [] immediately in findMany when limit <= 0 without querying MongoDB', async () => {
    const find = vi.fn()
    const db = {
      collection: () => ({ find }),
    } as unknown as Db
    const adapter = mongodbAdapter(db, { createIndexes: false })
    adapter.setup?.(suiteSetup('string'))

    expect(await adapter.findMany({ model: ITEM, limit: 0 })).toEqual([])
    expect(await adapter.findMany({ model: ITEM, limit: -5 })).toEqual([])
    expect(find).not.toHaveBeenCalled()
  })

  it('emits string $regex with \\x00 escaping and PCRE \\A / \\z anchors safe for BSON', () => {
    const contains = buildFilter([{ field: 'label', operator: 'contains', value: 'a.b\0c' }])
    const starts = buildFilter([{ field: 'label', operator: 'starts_with', value: 'pre\0' }])
    const ends = buildFilter([{ field: 'label', operator: 'ends_with', value: 'suf\0' }])

    expect(contains).toEqual({ label: { $regex: 'a\\.b\\x00c' } })
    expect(starts).toEqual({ label: { $regex: '\\Apre\\x00' } })
    expect(ends).toEqual({ label: { $regex: 'suf\\x00\\z' } })
    expect(() => BSON.serialize(contains)).not.toThrow()
    expect(() => BSON.serialize(starts)).not.toThrow()
    expect(() => BSON.serialize(ends)).not.toThrow()
  })

  it('wires close() to client.close() when client is provided and omits it on tx or without client', async () => {
    const close = vi.fn(async () => undefined)
    const session = {
      withTransaction: async <R>(run: () => Promise<R>) => run(),
      endSession: async () => undefined,
    }
    const client = {
      startSession: () => session,
      close,
    } as unknown as MongoClient
    const db = { collection: () => ({}) } as unknown as Db

    const withClient = mongodbAdapter(db, { client, createIndexes: false })
    withClient.setup?.(suiteSetup('string'))

    let txHasClose = true
    await withClient.transaction?.(async (tx) => {
      txHasClose = tx.close !== undefined
    })
    await withClient.close?.()

    expect(txHasClose).toBe(false)
    expect(close).toHaveBeenCalledTimes(1)

    const withoutClient = mongodbAdapter(db, { createIndexes: false })
    withoutClient.setup?.(suiteSetup('string'))
    expect(withoutClient.close).toBeUndefined()
  })
})
