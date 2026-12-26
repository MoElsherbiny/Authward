import { describe, expect, it, vi } from 'vitest'
import {
  bearerFetch,
  createPkcePair,
  expoCrypto,
  memoryTokens,
  type SecureStoreModule,
  secureStoreTokens,
  webCrypto,
} from '../src/index'
import { challengeOf } from '../src/server'

function recorder(response: () => Response) {
  const calls: { url: string; headers: Headers }[] = []
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) })
    return response()
  }) as typeof globalThis.fetch
  return { fetch, calls }
}

describe('bearerFetch', () => {
  it('sends the stored token only to the auth origin', async () => {
    // Arrange
    const { fetch, calls } = recorder(() => new Response('{}'))
    const send = bearerFetch({ origin: 'https://api.example', tokens: memoryTokens('t-1'), fetch })

    // Act
    await send('https://api.example/api/auth/get-session')
    await send('https://cdn.example/image.png')

    // Assert
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer t-1')
    expect(calls[1]?.headers.get('authorization')).toBeNull()
  })

  it('saves the token from set-auth-token', async () => {
    // Arrange
    const tokens = memoryTokens()
    const { fetch } = recorder(() => new Response('{}', { headers: { 'set-auth-token': 't-2' } }))
    const send = bearerFetch({ origin: 'https://api.example', tokens, fetch })

    // Act
    await send('https://api.example/api/auth/expo/exchange', { method: 'POST' })

    // Assert
    expect(await tokens.get()).toBe('t-2')
  })

  it.each([
    ['sign-out', '/api/auth/sign-out', '{"success":true}'],
    ['a session the server no longer has', '/api/auth/get-session', 'null'],
  ])('forgets the token after %s', async (_name, path, body) => {
    // Arrange
    const tokens = memoryTokens('t-3')
    const { fetch } = recorder(() => new Response(body))
    const send = bearerFetch({ origin: 'https://api.example', tokens, fetch })

    // Act
    await send(`https://api.example${path}`)

    // Assert
    expect(await tokens.get()).toBeNull()
  })

  it('keeps the token when the network fails a request', async () => {
    // Arrange
    const tokens = memoryTokens('t-4')
    const { fetch } = recorder(() => new Response('oops', { status: 503 }))
    const send = bearerFetch({ origin: 'https://api.example', tokens, fetch })

    // Act
    await send('https://api.example/api/auth/get-session')

    // Assert
    expect(await tokens.get()).toBe('t-4')
  })
})

describe('secureStoreTokens', () => {
  it('stores on this device only, while unlocked, and reads disk once', async () => {
    // Arrange
    const disk = new Map<string, string>()
    const store: SecureStoreModule = {
      getItemAsync: vi.fn(async (key: string) => disk.get(key) ?? null),
      setItemAsync: vi.fn(async (key: string, value: string) => void disk.set(key, value)),
      deleteItemAsync: vi.fn(async (key: string) => void disk.delete(key)),
      WHEN_UNLOCKED_THIS_DEVICE_ONLY: 7,
    }
    const tokens = secureStoreTokens(store, { requireAuthentication: true })

    // Act
    await tokens.get()
    await tokens.get()
    await tokens.set('t-5')
    const read = await tokens.get()
    await tokens.clear()

    // Assert
    expect(read).toBe('t-5')
    expect(store.getItemAsync).toHaveBeenCalledTimes(1)
    expect(store.setItemAsync).toHaveBeenCalledWith('authward.session_token', 't-5', {
      keychainAccessible: 7,
      requireAuthentication: true,
    })
    expect(disk.size).toBe(0)
  })

  it('refuses a key expo-secure-store would reject', () => {
    // Arrange
    const store = {} as SecureStoreModule

    // Act, Assert
    expect(() => secureStoreTokens(store, { key: 'bad key/' })).toThrow(/invalid key/)
  })
})

describe('createPkcePair', () => {
  it('makes a 43-character verifier whose S256 challenge the server agrees with', async () => {
    // Arrange, Act
    const pair = await createPkcePair(webCrypto())

    // Assert
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(pair.challenge).toBe(await challengeOf(pair.verifier))
  })

  it('works with expo-crypto', async () => {
    // Arrange
    const module = {
      getRandomValues: (array: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(array),
      digest: (_algorithm: string, data: Uint8Array<ArrayBuffer>) =>
        crypto.subtle.digest('SHA-256', data),
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    }

    // Act
    const pair = await createPkcePair(expoCrypto(module))

    // Assert
    expect(pair.challenge).toBe(await challengeOf(pair.verifier))
  })

  it('never repeats a verifier', async () => {
    // Arrange, Act
    const verifiers = await Promise.all(
      Array.from({ length: 20 }, () => createPkcePair(webCrypto())),
    )

    // Assert
    expect(new Set(verifiers.map((pair) => pair.verifier)).size).toBe(20)
  })
})
