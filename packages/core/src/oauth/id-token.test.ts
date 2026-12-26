import { afterEach, describe, expect, it, vi } from 'vitest'
import { MockProvider } from '../../test/fixtures/mock-provider'
import { bytesToBase64Url, utf8ToBytes } from '../crypto/encoding'
import { claimTrue, clearJwksCache, type IdTokenCheck, verifyIdToken } from './id-token'

afterEach(() => clearJwksCache())

const ISSUER = 'https://id.example'
const routes = {
  authorization: `${ISSUER}/authorize`,
  token: `${ISSUER}/token`,
  jwks: `${ISSUER}/jwks`,
  issuer: ISSUER,
}
const part = (value: unknown) => bytesToBase64Url(utf8ToBytes(JSON.stringify(value)))

function setup(overrides: Partial<IdTokenCheck> = {}) {
  const mock = new MockProvider(routes)
  const now = new Date()
  const seconds = Math.floor(now.getTime() / 1000)
  const claims = { iss: ISSUER, sub: 'u1', aud: 'client-id', exp: seconds + 300, iat: seconds }
  const check: IdTokenCheck = {
    endpoints: routes,
    audiences: ['client-id'],
    nonce: undefined,
    now,
    fetch: mock.fetch,
    ...overrides,
  }
  return { mock, claims, check }
}

describe('verifyIdToken', () => {
  it('accepts a token signed by the provider with matching claims', async () => {
    // Arrange
    const { mock, claims, check } = setup({ nonce: 'n-1' })
    const token = await mock.signIdToken({ ...claims, nonce: 'n-1' })

    // Act
    const verified = await verifyIdToken(token, check)

    // Assert
    expect(verified.sub).toBe('u1')
  })

  it.each([
    ['a wrong audience', { aud: 'someone-else' }],
    ['a wrong issuer', { iss: 'https://evil.example' }],
    ['an expired token', { exp: Math.floor(Date.now() / 1000) - 120 }],
    ['a token issued in the future', { iat: Math.floor(Date.now() / 1000) + 600 }],
    ['a missing subject', { sub: '' }],
    ['a wrong nonce', { nonce: 'other' }],
  ])('rejects %s', async (_label, change) => {
    // Arrange
    const { mock, claims, check } = setup({ nonce: 'n-1' })
    const token = await mock.signIdToken({ ...claims, nonce: 'n-1', ...change })

    // Act
    const result = verifyIdToken(token, check)

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'INVALID_ID_TOKEN' })
  })

  it('accepts any of several audiences, as an array', async () => {
    // Arrange
    const { mock, claims, check } = setup({ audiences: ['web', 'ios'] })
    const token = await mock.signIdToken({ ...claims, aud: ['ios', 'other'], azp: 'ios' })
    const noParty = await mock.signIdToken({ ...claims, aud: ['ios', 'other'] })
    const otherParty = await mock.signIdToken({ ...claims, aud: ['ios', 'other'], azp: 'other' })

    // Act
    const verified = await verifyIdToken(token, check)
    const [missing, foreign] = await Promise.allSettled([
      verifyIdToken(noParty, check),
      verifyIdToken(otherParty, check),
    ])

    // Assert
    expect(verified.aud).toEqual(['ios', 'other'])
    expect(missing.status).toBe('rejected')
    expect(foreign.status).toBe('rejected')
  })

  it('refuses a token that carries a nonce when none is checked', async () => {
    // Arrange
    const { mock, claims, check } = setup()
    const token = await mock.signIdToken({ ...claims, nonce: 'from-another-sign-in' })

    // Act
    const result = verifyIdToken(token, { ...check, nonce: undefined })

    // Assert
    await expect(result).rejects.toThrow()
  })

  it.each(['none', 'HS256'])('rejects a token with alg %s', async (alg) => {
    // Arrange
    const { mock, claims, check } = setup()
    const signed = await mock.signIdToken(claims)
    const [, payload, signature] = signed.split('.')
    const token = `${part({ alg, kid: mock.kid })}.${payload}.${alg === 'none' ? '' : signature}`

    // Act
    const result = verifyIdToken(token, check)

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'INVALID_ID_TOKEN' })
  })

  it('rejects a token whose claims were changed after signing', async () => {
    // Arrange
    const { mock, claims, check } = setup()
    const [header, , signature] = (await mock.signIdToken(claims)).split('.')
    const token = `${header}.${part({ ...claims, sub: 'admin' })}.${signature}`

    // Act
    const result = verifyIdToken(token, check)

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'INVALID_ID_TOKEN' })
  })

  it('fetches the keys again once after the provider rotates its key, respecting a 30s refetch cooldown', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const { mock, claims, check } = setup()
      await verifyIdToken(await mock.signIdToken(claims), check)
      mock.rotateKey('key-2')
      const token = await mock.signIdToken(claims)

      // Within 30s of the initial fetch, wait 31s so rotation refetch is allowed
      vi.setSystemTime(Date.now() + 31_000)

      // Act
      const verified = await verifyIdToken(token, check)

      // Assert
      expect(verified.sub).toBe('u1')
      expect(mock.requests.filter((request) => request.url === routes.jwks)).toHaveLength(2)

      // A flood of unknown kids right after the refetch must NOT hammer the remote JWKS endpoint
      const stranger = new MockProvider(routes)
      stranger.kid = 'unknown-flood-1'
      await expect(verifyIdToken(await stranger.signIdToken(claims), check)).rejects.toMatchObject({
        code: 'INVALID_ID_TOKEN',
      })
      stranger.kid = 'unknown-flood-2'
      await expect(verifyIdToken(await stranger.signIdToken(claims), check)).rejects.toMatchObject({
        code: 'INVALID_ID_TOKEN',
      })
      expect(mock.requests.filter((request) => request.url === routes.jwks)).toHaveLength(2)

      // After 30s cooldown passes, a single refetch is allowed again
      vi.setSystemTime(Date.now() + 31_000)
      await expect(verifyIdToken(await stranger.signIdToken(claims), check)).rejects.toMatchObject({
        code: 'INVALID_ID_TOKEN',
      })
      expect(mock.requests.filter((request) => request.url === routes.jwks)).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects a token signed with an unknown key after one refetch', async () => {
    // Arrange
    const { claims, check } = setup()
    const stranger = new MockProvider(routes)
    stranger.kid = 'key-9'
    const token = await stranger.signIdToken(claims)

    // Act
    const result = verifyIdToken(token, check)

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'INVALID_ID_TOKEN' })
  })

  it('rejects a token when the provider has no key set', async () => {
    // Arrange
    const { mock, claims, check } = setup()
    const { jwks: _jwks, ...endpoints } = check.endpoints

    // Act
    const result = verifyIdToken(await mock.signIdToken(claims), { ...check, endpoints })

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'INVALID_ID_TOKEN' })
  })

  it('rejects text that is not a JWT', async () => {
    // Arrange
    const { check } = setup()

    // Act
    const result = verifyIdToken('not.a-jwt', check)

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'INVALID_ID_TOKEN' })
  })
})

describe('claimTrue', () => {
  it('reads true and "true" as true, and anything else as false', () => {
    // Arrange
    const values = [true, 'true', false, 'false', 1, undefined]

    // Act
    const read = values.map(claimTrue)

    // Assert
    expect(read).toEqual([true, true, false, false, false, false])
  })
})
