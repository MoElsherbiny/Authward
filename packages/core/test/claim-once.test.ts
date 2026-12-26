import { describe, expect, it, vi } from 'vitest'
import { claimOnce } from '../src/verification/claim'
import { emailAuth } from './fixtures/email-auth'

async function setup() {
  const { auth, adapter } = emailAuth()
  const context = await auth.$context
  const start = Date.now()
  const at = (seconds: number) => ({ ...context, now: () => new Date(start + seconds * 1000) })
  return { context, adapter, at }
}

describe('claimOnce', () => {
  it('lets one of several parallel callers win, per purpose and key', async () => {
    // Arrange
    const { context, adapter } = await setup()

    // Act
    const race = await Promise.all([1, 2, 3].map(() => claimOnce(context, 'totp', 'code-1', 60)))
    const otherKey = await claimOnce(context, 'totp', 'code-2', 60)
    const otherPurpose = await claimOnce(context, 'backup', 'code-1', 60)

    // Assert
    expect(race.filter(Boolean)).toHaveLength(1)
    expect([otherKey, otherPurpose]).toEqual([true, true])
    expect(JSON.stringify(adapter.tables.verification)).not.toContain('code-1')
  })

  it('can be made again only once the first claim has expired', async () => {
    // Arrange
    const { at } = await setup()
    await claimOnce(at(0), 'totp', 'code', 60)

    // Act
    const early = await claimOnce(at(59), 'totp', 'code', 60)
    const after = await claimOnce(at(60), 'totp', 'code', 60)
    const again = await claimOnce(at(61), 'totp', 'code', 60)

    // Assert
    expect([early, after, again]).toEqual([false, true, false])
  })

  it('refuses when the row it lost to is gone each time it looks', async () => {
    // Arrange
    const { context } = await setup()
    await claimOnce(context, 'totp', 'code', 60)
    const store = { ...context.store, findOne: async () => null }

    // Act
    const claimed = await claimOnce({ ...context, store }, 'totp', 'code', 60)

    // Assert
    expect(claimed).toBe(false)
  })

  it('passes a database failure on instead of counting it as a claim', async () => {
    // Arrange
    const { context } = await setup()
    const create = vi.fn(async () => {
      throw new Error('database down')
    })

    // Act
    const result = claimOnce({ ...context, store: { ...context.store, create } }, 'p', 'k', 60)

    // Assert
    await expect(result).rejects.toThrow('database down')
  })
})
