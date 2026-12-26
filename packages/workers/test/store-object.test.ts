import { describe, expect, it } from 'vitest'
import { AuthwardStore } from '../src/store-object'
import { fakeObjectStorage } from './fakes'

const RULE = { window: 60, max: 5 }

function post(body: unknown, method = 'POST'): Request {
  return new Request('https://authward-store/', {
    method,
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })
}

describe('AuthwardStore', () => {
  it.each([
    ['not JSON', '{'],
    ['an unknown op', { op: 'drop', key: 'k' }],
    ['an empty key', { op: 'get', key: '' }],
    ['a key over 512 characters', { op: 'get', key: 'k'.repeat(513) }],
    ['a value over 64 KiB', { op: 'set', key: 'k', value: 'v'.repeat(65 * 1024) }],
    ['a negative expiry', { op: 'set', key: 'k', value: 'v', ttl: -1 }],
    [
      'a rule that is not whole numbers',
      { op: 'hit', key: 'k', rule: { window: 0.5, max: 1 }, now: 1 },
    ],
    ['a hit with no time', { op: 'hit', key: 'k', rule: RULE }],
  ])('refuses %s', async (_name, body) => {
    // Arrange
    const store = new AuthwardStore({ storage: fakeObjectStorage().storage })

    // Act
    const response = await store.fetch(post(body))

    // Assert
    expect(response.status).toBe(400)
  })

  it('answers 405 to anything but POST', async () => {
    // Arrange
    const store = new AuthwardStore({ storage: fakeObjectStorage().storage })

    // Act
    const response = await store.fetch(post(null, 'GET'))

    // Assert
    expect(response.status).toBe(405)
  })

  it('keeps counters apart from stored values with the same key', async () => {
    // Arrange
    const state = fakeObjectStorage()
    const store = new AuthwardStore({ storage: state.storage })

    // Act
    await store.fetch(post({ op: 'set', key: 'k', value: 'session' }))
    await store.fetch(post({ op: 'hit', key: 'k', rule: RULE, now: Date.now() }))

    // Assert
    expect(await (await store.fetch(post({ op: 'get', key: 'k' }))).json()).toEqual({
      value: 'session',
    })
    expect(state.keys()).toEqual(['hit:k', 'kv:k'])
  })
})
