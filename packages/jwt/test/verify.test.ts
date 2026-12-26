import { afterEach, describe, expect, it, vi } from 'vitest'
import { createJwtVerifier } from '../src/verify'
import { BASE, jwtAuth, tokenFor } from './fixtures/harness'

const JWKS_URL = 'https://id.test/api/auth/jwks'

/** Serves the auth server's JWKS at the HTTPS address a separate service would use. */
function serveJwks(auth: { handler: (request: Request) => Promise<Response> }) {
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    return auth.handler(new Request(`${BASE}${url.pathname}`))
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createJwtVerifier on a separate service', () => {
  it('accepts a token using only the public JWKS', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const token = await tokenFor(auth)
    serveJwks(auth)
    const verify = createJwtVerifier({ jwksUrl: JWKS_URL, issuer: BASE, audience: BASE })

    // Act
    const claims = await verify(token)

    // Assert
    expect(claims).toMatchObject({ email: 'ada@example.com', iss: BASE })
  })

  it('refuses a token for another audience or issuer', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const token = await tokenFor(auth)
    serveJwks(auth)
    const otherAudience = createJwtVerifier({ jwksUrl: JWKS_URL, issuer: BASE, audience: ['x'] })
    const otherIssuer = createJwtVerifier({
      jwksUrl: JWKS_URL,
      issuer: 'https://x',
      audience: BASE,
    })

    // Act
    const results = [await otherAudience(token), await otherIssuer(token)]

    // Assert
    expect(results).toEqual([null, null])
  })

  it('refuses an algorithm it was not told to accept, and oversized input', async () => {
    // Arrange
    const { auth } = jwtAuth({ algorithm: 'RS256' })
    const token = (await auth.api.signJwt({ body: { subject: 'svc' } })).token
    serveJwks(auth)
    const verify = createJwtVerifier({ jwksUrl: JWKS_URL, issuer: BASE, audience: BASE })

    // Act
    const results = [await verify(token), await verify('a'.repeat(9000))]

    // Assert
    expect(results).toEqual([null, null])
  })

  it('refuses a token whose signature is spelled with spare bits', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const token = await tokenFor(auth)
    serveJwks(auth)
    const verify = createJwtVerifier({ jwksUrl: JWKS_URL, issuer: BASE, audience: BASE })
    const last = token.at(-1) ?? 'A'
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const index = alphabet.indexOf(last)
    const twin = alphabet[(index & ~0b1111) | ((index + 1) & 0b1111)] ?? last

    // Act
    const results = [await verify(token), await verify(token.slice(0, -1) + twin)]

    // Assert
    expect(results[0]).not.toBeNull()
    expect(results[1]).toBeNull()
  })

  it('refuses a plain http JWKS URL unless told it is local development', () => {
    // Act
    const insecure = () =>
      createJwtVerifier({ jwksUrl: `${BASE}/jwks`, issuer: BASE, audience: BASE })
    const local = () =>
      createJwtVerifier({
        jwksUrl: `${BASE}/jwks`,
        issuer: BASE,
        audience: BASE,
        allowInsecureUrl: true,
      })

    // Assert
    expect(insecure).toThrow(/https/)
    expect(local).not.toThrow()
  })

  it('refuses an out-of-range clock tolerance and invalid typ', () => {
    // Act
    const badClock = () =>
      createJwtVerifier({ jwksUrl: JWKS_URL, issuer: BASE, audience: BASE, clockTolerance: 600 })
    const badTyp = () =>
      createJwtVerifier({ jwksUrl: JWKS_URL, issuer: BASE, audience: BASE, typ: 'evil' as never })

    // Assert
    expect(badClock).toThrow(/clockTolerance/)
    expect(badTyp).toThrow(/typ/)
  })

  it('enforces typ isolation between JWT, at+jwt, and client+jwt', async () => {
    // Arrange
    const { auth } = jwtAuth({
      clientCredentials: { scopes: ['read'] },
      oidcProvider: { loginPage: '/sign-in', consentPage: '/consent', scopes: ['notes:read'] },
    })
    const sessionToken = await tokenFor(auth)
    const created = await auth.api.createOAuthClient({ body: { name: 'Svc', scopes: ['read'] } })
    const m2mRes = await auth.handler(
      new Request(`${BASE}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: BASE,
          authorization: `Basic ${btoa(`${created.client.clientId}:${created.clientSecret}`)}`,
        },
        body: 'grant_type=client_credentials',
      }),
    )
    const m2mToken = ((await m2mRes.json()) as { access_token: string }).access_token
    serveJwks(auth)
    const asSession = createJwtVerifier({
      jwksUrl: JWKS_URL,
      issuer: `${BASE}/api/auth`,
      audience: `${BASE}/api/auth`,
    })
    const asAccess = createJwtVerifier({
      jwksUrl: JWKS_URL,
      issuer: `${BASE}/api/auth`,
      audience: `${BASE}/api/auth`,
      typ: 'at+jwt',
    })
    const asClient = createJwtVerifier({
      jwksUrl: JWKS_URL,
      issuer: `${BASE}/api/auth`,
      audience: `${BASE}/api/auth`,
      typ: 'client+jwt',
    })

    // Act & Assert
    expect(await asSession(sessionToken)).not.toBeNull()
    expect(await asAccess(sessionToken)).toBeNull()
    expect(await asClient(sessionToken)).toBeNull()
    expect(await asClient(m2mToken)).not.toBeNull()
    expect(await asSession(m2mToken)).toBeNull()
    expect(await asAccess(m2mToken)).toBeNull()
  })
})
