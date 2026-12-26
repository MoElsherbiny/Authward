import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeAdapter, TEST_SECRET } from '../../test/fixtures/fake-adapter'
import { createAuth } from '../create-auth'
import { consumeToken, issueToken, peekToken } from './tokens'

afterEach(() => {
  vi.useRealTimers()
})

async function setup() {
  const adapter = fakeAdapter()
  const auth = createAuth({ secret: TEST_SECRET, database: adapter, baseURL: 'http://app.test' })
  return { context: await auth.$context, adapter }
}

describe('single-use tokens', () => {
  it('stores only a hash and works once', async () => {
    // Arrange
    const { context, adapter } = await setup()
    const token = await issueToken(context, 'verify-email', 'user-1', 3600)

    // Act
    const first = await consumeToken(context, 'verify-email', token)
    const second = await consumeToken(context, 'verify-email', token)

    // Assert
    expect(JSON.stringify(adapter.tables)).not.toContain(token)
    expect(first).toBe('user-1')
    expect(second).toBeNull()
  })

  it('keeps only the newest token for a purpose and subject', async () => {
    // Arrange
    const { context } = await setup()
    const old = await issueToken(context, 'reset-password', 'user-1', 3600)
    const fresh = await issueToken(context, 'reset-password', 'user-1', 3600)

    // Act
    const oldResult = await consumeToken(context, 'reset-password', old)
    const freshResult = await consumeToken(context, 'reset-password', fresh)

    // Assert
    expect(oldResult).toBeNull()
    expect(freshResult).toBe('user-1')
  })

  it('refuses a token issued for another purpose and leaves it usable', async () => {
    // Arrange
    const { context } = await setup()
    const token = await issueToken(context, 'delete-user', 'user-1', 3600)

    // Act
    const wrong = await consumeToken(context, 'reset-password', token)
    const right = await consumeToken(context, 'delete-user', token)

    // Assert
    expect(wrong).toBeNull()
    expect(right).toBe('user-1')
  })

  it('refuses an expired token and deletes it', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { context, adapter } = await setup()
    const token = await issueToken(context, 'verify-email', 'user-1', 60)
    vi.setSystemTime(Date.now() + 61_000)

    // Act
    const peeked = await peekToken(context, 'verify-email', token)
    const used = await consumeToken(context, 'verify-email', token)

    // Assert
    expect(peeked).toBeNull()
    expect(used).toBeNull()
    expect(adapter.tables.verification).toHaveLength(0)
  })

  it('lets one of two racing requests win', async () => {
    // Arrange
    const { context } = await setup()
    const token = await issueToken(context, 'verify-email', 'user-1', 3600)

    // Act
    const results = await Promise.all([
      consumeToken(context, 'verify-email', token),
      consumeToken(context, 'verify-email', token),
    ])

    // Assert
    expect(results.filter((result) => result !== null)).toHaveLength(1)
  })

  it('peeks without using the token, and refuses empty input', async () => {
    // Arrange
    const { context } = await setup()
    const token = await issueToken(context, 'reset-password', 'user-1', 3600)

    // Act
    const peeked = await peekToken(context, 'reset-password', token)
    const empty = await peekToken(context, 'reset-password', '')

    // Assert
    expect(peeked).toBe('user-1')
    expect(empty).toBeNull()
    expect(await consumeToken(context, 'reset-password', token)).toBe('user-1')
  })
})
