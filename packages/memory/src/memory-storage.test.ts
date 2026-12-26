import { runSecondaryStorageSuite } from '@authward/test-utils'
import { describe, expect, it } from 'vitest'
import { memoryStorage } from './memory-storage'

let suiteTime = 1_000_000
runSecondaryStorageSuite({
  name: 'memoryStorage',
  make: () => {
    suiteTime = 1_000_000
    return memoryStorage({ now: () => suiteTime })
  },
  advanceTime: (ms) => {
    suiteTime += ms
  },
})

describe('memoryStorage', () => {
  it('stores and reads a value', async () => {
    // Arrange
    const storage = memoryStorage()

    // Act
    await storage.set('a', '1')

    // Assert
    expect(await storage.get('a')).toBe('1')
    expect(await storage.get('missing')).toBeNull()
  })

  it('expires a value after its ttl', async () => {
    // Arrange
    let time = 1_000
    const storage = memoryStorage({ now: () => time })
    await storage.set('a', '1', 10)

    // Act
    time += 9_999
    const before = await storage.get('a')
    time += 1
    const after = await storage.get('a')

    // Assert
    expect(before).toBe('1')
    expect(after).toBeNull()
    expect(storage.dump()).toEqual({})
  })

  it('deletes a value and lists only live keys', async () => {
    // Arrange
    let time = 0
    const storage = memoryStorage({ now: () => time })
    await storage.set('keep', 'yes')
    await storage.set('gone', 'no')
    await storage.set('short', 'x', 1)

    // Act
    await storage.delete('gone')
    time = 5_000

    // Assert
    expect(storage.dump()).toEqual({ keep: 'yes' })
  })
})
