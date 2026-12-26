import { createLocalJWKSet, decodeJwt, jwtVerify } from 'jose'
import { describe, expect, it } from 'vitest'
import { BASE, base64Url, get, jwtAuth, kidOf, part, signedUp, tokenFor } from './fixtures/harness'

describe('GET /token', () => {
  it('refuses a caller who is not signed in', async () => {
    // Arrange
    const { auth } = jwtAuth()

    // Act
    const response = await get(auth, '/token')

    // Assert
    expect(response.status).toBe(401)
  })

  it('returns a short-lived ES256 token that the published JWKS verifies', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const token = await tokenFor(auth)

    // Act
    const { keys } = await (await get(auth, '/jwks')).json()
    const { payload, protectedHeader } = await jwtVerify(token, createLocalJWKSet({ keys }), {
      issuer: BASE,
      audience: BASE,
    })

    // Assert
    expect(protectedHeader).toMatchObject({ alg: 'ES256', typ: 'JWT', kid: keys[0].kid })
    expect(payload).toMatchObject({ email: 'ada@example.com', email_verified: false, name: 'Ada' })
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(900)
    expect(payload.jti).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('is never cached and uses custom claims without letting them replace sub', async () => {
    // Arrange
    const { auth } = jwtAuth({
      audience: 'https://api.test',
      definePayload: ({ user }: { user: { id: string } }) => ({
        sub: 'someone-else',
        role: 'reader',
        uid: user.id,
      }),
    })
    const cookie = await signedUp(auth)

    // Act
    const response = await get(auth, '/token', cookie)
    const claims = decodeJwt((await response.json()).token)

    // Assert
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(claims.sub).toBe(claims.uid)
    expect(claims).toMatchObject({ role: 'reader', aud: 'https://api.test' })
  })
})

describe('GET /jwks', () => {
  it('publishes public keys only, with the private key sealed in the database', async () => {
    // Arrange
    const { auth, database } = jwtAuth()
    await tokenFor(auth)

    // Act
    const response = await get(auth, '/jwks')
    const { keys } = await response.json()
    const rows = (await database.findMany({ model: 'jwks' })) as { privateKey: string }[]

    // Assert
    expect(response.headers.get('cache-control')).toBe('public, max-age=300')
    expect(Object.keys(keys[0]).sort()).toEqual(['alg', 'crv', 'kid', 'kty', 'use', 'x', 'y'])
    expect(rows).toHaveLength(1)
    expect(rows[0]?.privateKey).not.toContain('"d"')
  })

  it('is empty until the first token is signed', async () => {
    // Arrange
    const { auth } = jwtAuth()

    // Act
    const { keys } = await (await get(auth, '/jwks')).json()

    // Assert
    expect(keys).toEqual([])
  })
})

describe('verifyJwt', () => {
  it('accepts a token this app signed and returns its claims', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const token = await tokenFor(auth)

    // Act
    const { claims } = await auth.api.verifyJwt({ body: { token } })

    // Assert
    expect(claims?.email).toBe('ada@example.com')
  })

  it('refuses a token whose payload was changed', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const [header, , signature] = (await tokenFor(auth)).split('.')
    const forged = `${header}.${part({ sub: 'admin', iss: BASE, aud: BASE })}.${signature}`

    // Act
    const { claims } = await auth.api.verifyJwt({ body: { token: forged } })

    // Assert
    expect(claims).toBeNull()
  })

  it('refuses alg "none" and an HMAC token keyed with the public key', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const token = await tokenFor(auth)
    const kid = kidOf(token)
    const now = Math.floor(Date.now() / 1000)
    const body = part({ sub: 'admin', iss: BASE, aud: BASE, iat: now, exp: now + 60, jti: 'x' })
    const { keys } = await (await get(auth, '/jwks')).json()
    const hmacKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(JSON.stringify(keys[0])),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const hsHeader = part({ alg: 'HS256', typ: 'JWT', kid })
    const mac = await crypto.subtle.sign(
      'HMAC',
      hmacKey,
      new TextEncoder().encode(`${hsHeader}.${body}`),
    )

    // Act
    const none = await auth.api.verifyJwt({
      body: { token: `${part({ alg: 'none', typ: 'JWT', kid })}.${body}.` },
    })
    const confused = await auth.api.verifyJwt({
      body: { token: `${hsHeader}.${body}.${base64Url(new Uint8Array(mac))}` },
    })

    // Assert
    expect(none.claims).toBeNull()
    expect(confused.claims).toBeNull()
  })

  it('refuses a token signed by another app with its own keys', async () => {
    // Arrange
    const { auth } = jwtAuth()
    await tokenFor(auth)
    const other = jwtAuth().auth
    const foreign = await tokenFor(other)

    // Act
    const { claims } = await auth.api.verifyJwt({ body: { token: foreign } })

    // Assert
    expect(claims).toBeNull()
  })

  it('refuses a token signed with its keys but for another audience', async () => {
    // Arrange
    const { auth: signer, database } = jwtAuth({ audience: 'https://other.test' })
    const token = await tokenFor(signer)
    const checker = jwtAuth({}, { database }).auth

    // Act
    const result = await checker.api.verifyJwt({ body: { token } })

    // Assert
    expect(result.claims).toBeNull()
  })

  it('refuses any token before keys exist, and oversized input', async () => {
    // Arrange
    const token = await tokenFor(jwtAuth().auth)
    const { auth } = jwtAuth()

    // Act
    const empty = await auth.api.verifyJwt({ body: { token } })
    const huge = await auth.api.verifyJwt({ body: { token: 'a'.repeat(9000) } }).catch(() => null)

    // Assert
    expect(empty.claims).toBeNull()
    expect(huge?.claims ?? null).toBeNull()
  })
})
