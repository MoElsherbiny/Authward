import { describe, expect, it } from 'vitest'
import { memoryLockoutStore } from './lockout-store'

const WINDOW = 900

describe('memoryLockoutStore', () => {
  it('never holds more than its cap, and keeps a locked account locked in a flood', async () => {
    // Arrange
    const store = memoryLockoutStore(100)
    for (let i = 0; i < 10; i++) await store.claim('victim', 0, WINDOW)
    await store.lock('victim', 900_000, 0)

    // Act
    for (let i = 0; i < 1000; i++) await store.claim(`random-${i}`, 1, WINDOW)
    const victim = await store.claim('victim', 2, WINDOW)
    const evicted = await store.claim('random-0', 2, WINDOW)

    // Assert
    expect(victim.count).toBe(11)
    expect(evicted.count).toBe(1)
  })

  it('drops ended counts before running ones', async () => {
    // Arrange
    const store = memoryLockoutStore(2)
    await store.claim('old', 0, 1)
    await store.claim('running', 500, WINDOW)

    // Act
    await store.claim('new', 2000, WINDOW)

    // Assert
    expect((await store.claim('running', 2001, WINDOW)).count).toBe(2)
  })

  it('makes room when every entry is locked', async () => {
    // Arrange
    const store = memoryLockoutStore(1)
    await store.claim('a', 0, WINDOW)
    await store.lock('a', 900_000, 0)

    // Act
    const next = await store.claim('b', 1, WINDOW)

    // Assert
    expect(next.count).toBe(1)
    expect((await store.claim('a', 2, WINDOW)).count).toBe(1)
  })
})
