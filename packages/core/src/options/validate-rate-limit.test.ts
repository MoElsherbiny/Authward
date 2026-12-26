import { describe, expect, it } from 'vitest'
import { resolveRateLimit } from './validate-rate-limit'

describe('where limits and lockouts are counted', () => {
  it('uses the database when the app brings its own request counter', () => {
    // Arrange
    const store = { hit: async () => ({ count: 1, resetAt: 0 }) }

    // Act
    const own = resolveRateLimit({ store }, [], undefined)
    const plain = resolveRateLimit(undefined, [], undefined)

    // Assert
    expect(own.storage).toBe('database')
    expect(plain.storage).toBe('memory')
  })
})
