import { describe, expect, it } from 'vitest'
import { AuthwardError } from '../domain/errors'
import type { Row } from '../storage/adapter'
import type { DataStore } from '../storage/data-store'
import { databaseRateLimitStore } from './stores'

const RULE = { window: 10, max: 5 }

/** A `rateLimit` table with one row at most, where tests can make writes fail. */
function table(over: Partial<DataStore> = {}, first: Row | null = null) {
  const state = { row: first }
  const store = {
    findOne: async () => state.row,
    create: async (_model: string, data: Row) => {
      state.row = data
      return data
    },
    updateMany: async (_model: string, _where: unknown, update: Row) => {
      state.row = { ...state.row, ...update }
      return 1
    },
    ...over,
  } as unknown as DataStore
  return { state, limiter: databaseRateLimitStore(store) }
}

describe('databaseRateLimitStore', () => {
  it('counts within a window and starts again after it', async () => {
    // Arrange
    const { limiter } = table()

    // Act
    const hits = [
      await limiter.hit('k', RULE, 0),
      await limiter.hit('k', RULE, 9_999),
      await limiter.hit('k', RULE, 10_000),
    ]

    // Assert
    expect(hits).toEqual([
      { count: 1, resetAt: 10_000 },
      { count: 2, resetAt: 10_000 },
      { count: 1, resetAt: 20_000 },
    ])
  })

  it('counts on top of the row another request made first', async () => {
    // Arrange
    const { state, limiter } = table({
      create: async () => {
        state.row = { key: 'k', count: 1, resetAt: 10_000 }
        throw new AuthwardError('CONFLICT')
      },
    })

    // Act
    const hit = await limiter.hit('k', RULE, 0)

    // Assert
    expect(hit).toEqual({ count: 2, resetAt: 10_000 })
  })

  it('treats a request that keeps losing the race as over the limit', async () => {
    // Arrange
    const row = { key: 'k', count: 1, resetAt: 10_000 }
    const { limiter } = table({ updateMany: async () => 0 }, row)

    // Act
    const hit = await limiter.hit('k', RULE, 0)

    // Assert
    expect(hit.count).toBeGreaterThan(RULE.max)
  })

  it('passes a database failure on instead of letting the request through', async () => {
    // Arrange
    const { limiter } = table({
      create: async () => {
        throw new Error('database down')
      },
    })

    // Act
    const hit = limiter.hit('k', RULE, 0)

    // Assert
    await expect(hit).rejects.toThrow('database down')
  })
})
