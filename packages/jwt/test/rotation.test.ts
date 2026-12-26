import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveJwt } from '../src/settings'
import { get, jwtAuth, kidOf, tokenFor } from './fixtures/harness'

const DAY = 86_400_000
const PAGES = { loginPage: '/sign-in', consentPage: '/consent' }

afterEach(() => {
  vi.useRealTimers()
})

describe('key rotation', () => {
  it('publishes the next key an hour before it signs, then keeps the old one for the grace period', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth } = jwtAuth({ rotateEvery: DAY / 1000, gracePeriod: DAY / 1000, expiresIn: 3600 })
    const oldKid = kidOf(await tokenFor(auth))
    const sign = async () =>
      kidOf((await auth.api.signJwt({ body: { subject: 'svc' } })).token) as string
    const published = async (): Promise<string[]> =>
      (await (await get(auth, '/jwks')).json()).keys.map((key: { kid: string }) => key.kid)

    // Act: nobody signed since, so the change is overdue by a minute
    vi.setSystemTime(Date.now() + DAY + 60_000)
    const overdue = await sign()
    const before = await published()
    vi.setSystemTime(Date.now() + 3_660_000)
    const after = await sign()

    // Assert
    expect(overdue).toBe(oldKid)
    expect(before).toHaveLength(2)
    expect(after).not.toBe(oldKid)
    expect(before).toContain(after)
    expect(await published()).toEqual([after, oldKid])
  })

  it('drops a retired key once its grace period is over', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth } = jwtAuth({ rotateEvery: DAY / 1000, gracePeriod: 3600, expiresIn: 3600 })
    const oldToken = await tokenFor(auth)
    vi.setSystemTime(Date.now() + 2 * DAY)

    // Act
    const fresh = await auth.api.signJwt({ body: { subject: 'svc' } })
    const { keys } = await (await get(auth, '/jwks')).json()
    const old = await auth.api.verifyJwt({ body: { token: oldToken } })

    // Assert
    expect(keys).toHaveLength(1)
    expect(keys[0].kid).toBe(kidOf(fresh.token))
    expect(old.claims).toBeNull()
  })

  it('refuses a token after it expires', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth } = jwtAuth({ expiresIn: 60 })
    const token = await tokenFor(auth)
    vi.setSystemTime(Date.now() + 61_000)

    // Act
    const { claims } = await auth.api.verifyJwt({ body: { token } })

    // Assert
    expect(claims).toBeNull()
  })

  it('settles on one key per secret when two deployments share a database', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, database } = jwtAuth()
    const other = jwtAuth({}, { database, secret: 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8' }).auth

    // Act
    const kids = new Set<string | undefined>()
    for (let round = 0; round < 10; round++) {
      for (const side of [auth, other])
        kids.add(kidOf((await side.api.signJwt({ body: { subject: 'svc' } })).token))
      vi.setSystemTime(Date.now() + 120_000)
    }

    // Assert
    expect(kids.size).toBe(2)
    expect((await database.findMany({ model: 'jwks' })).length).toBe(2)
  })

  it('reuses the opened key for a minute instead of reading the database each time', async () => {
    // Arrange
    const { auth, database } = jwtAuth()
    await auth.api.signJwt({ body: { subject: 'svc' } })
    const reads = vi.spyOn(database, 'findMany')

    // Act
    await auth.api.signJwt({ body: { subject: 'svc' } })

    // Assert
    expect(reads.mock.calls.filter(([args]) => args.model === 'jwks')).toEqual([])
  })

  it('rotates on request: gently, or at once with revoke after a leak', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const leaked = await tokenFor(auth)

    // Act
    const gentle = await auth.api.rotateSigningKeys({ body: {} })
    const still = await auth.api.signJwt({ body: { subject: 'svc' } })
    const revoked = await auth.api.rotateSigningKeys({ body: { revoke: true } })
    const old = await auth.api.verifyJwt({ body: { token: leaked } })
    const fresh = await auth.api.signJwt({ body: { subject: 'svc' } })

    // Assert
    expect(gentle.keys).toHaveLength(2)
    expect(kidOf(still.token)).toBe(kidOf(leaked))
    expect(revoked.keys).toHaveLength(1)
    expect(old.claims).toBeNull()
    expect(kidOf(fresh.token)).toBe(revoked.keys[0]?.kid)
  })

  it('makes a new key when the stored one was sealed with a retired secret', async () => {
    // Arrange
    const { auth, database } = jwtAuth()
    const oldToken = await tokenFor(auth)
    const other = jwtAuth({}, { database, secret: 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8' }).auth

    // Act
    const signed = await other.api.signJwt({ body: { subject: 'svc' } })

    // Assert
    expect(kidOf(signed.token)).not.toBe(kidOf(oldToken))
  })
})

describe('algorithms and server-only signing', () => {
  it.each(['EdDSA', 'RS256'] as const)('signs and verifies with %s', async (algorithm) => {
    // Arrange
    const { auth } = jwtAuth({ algorithm })

    // Act
    const { token } = await auth.api.signJwt({ body: { subject: 'svc', claims: { scope: 'x' } } })
    const { claims } = await auth.api.verifyJwt({ body: { token } })
    const { keys } = await (await get(auth, '/jwks')).json()

    // Assert
    expect(claims).toMatchObject({ sub: 'svc', scope: 'x' })
    expect(keys[0].alg).toBe(algorithm)
    expect(keys[0].d).toBeUndefined()
  })

  it('never lets passed claims replace iss, exp or jti, and caps the lifetime', async () => {
    // Arrange
    const { auth } = jwtAuth({ expiresIn: 600 })

    // Act
    const { token } = await auth.api.signJwt({
      body: { subject: 'svc', expiresIn: 86_400, claims: { iss: 'evil', exp: 9e9, jti: 'same' } },
    })
    const { claims } = await auth.api.verifyJwt({ body: { token } })

    // Assert
    expect(claims?.iss).toBe('http://app.test')
    expect(claims?.jti).not.toBe('same')
    expect((claims?.exp ?? 0) - (claims?.iat ?? 0)).toBe(600)
  })

  it('cannot be called over HTTP', async () => {
    // Arrange
    const { auth } = jwtAuth()

    // Act
    const response = await auth.handler(
      new Request('http://app.test/api/auth/jwt/sign', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://app.test' },
        body: JSON.stringify({ subject: 'admin' }),
      }),
    )

    // Assert
    expect(response.status).toBe(404)
  })
})

describe('options', () => {
  it.each([
    [{ algorithm: 'HS256' as never }, /algorithm/],
    [{ expiresIn: 10 }, /expiresIn/],
    [{ rotateEvery: 60 }, /rotateEvery/],
    [{ expiresIn: 3600, gracePeriod: 60 }, /gracePeriod/],
    [{ issuer: '' }, /issuer/],
    [{ issuer: 'http://id.example.com', oidcProvider: PAGES }, /issuer/],
    [{ issuer: 'https://id.example.com/?a=1', oidcProvider: PAGES }, /issuer/],
    [{ gracePeriod: 900, oidcProvider: { ...PAGES, idTokenExpiresIn: 86_400 } }, /gracePeriod/],
    [{ audience: [] }, /audience/],
  ])('refuses unsafe options %#', (options, message) => {
    // Act
    const resolve = () => resolveJwt(options)

    // Assert
    expect(resolve).toThrow(message)
  })

  it('needs an issuer or a baseURL', async () => {
    // Arrange
    const { auth } = jwtAuth({}, { baseURL: undefined as never })

    // Act
    const ready = auth.$context

    // Assert
    await expect(ready).rejects.toThrow(/issuer/)
  })

  it('accepts a list of audiences', async () => {
    // Arrange
    const { auth } = jwtAuth({ issuer: 'https://id.test', audience: ['a', 'b'] })

    // Act
    const { token } = await auth.api.signJwt({ body: { subject: 'svc' } })
    const { claims } = await auth.api.verifyJwt({ body: { token } })

    // Assert
    expect(claims?.aud).toEqual(['a', 'b'])
  })
})
