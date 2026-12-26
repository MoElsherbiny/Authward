import { describe, expect, it } from 'vitest'
import { memoryStorage } from '../src/memory-storage'

describe('memoryStorage increment', () => {
  it('counts from 1 and keeps the expiry set when the key was created', () => {
    // Arrange
    let now = 0
    const storage = memoryStorage({ now: () => now })

    // Act
    const first = storage.increment?.('k', 10)
    now = 9_000
    const second = storage.increment?.('k', 10)
    now = 10_000
    const afterExpiry = storage.increment?.('k', 10)

    // Assert
    expect([first, second, afterExpiry]).toEqual([1, 2, 1])
  })
})
