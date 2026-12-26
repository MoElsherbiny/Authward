import { afterEach, describe, expect, it, vi } from 'vitest'
import { wellKnownHandler } from '../src'
import { createResourceGuard } from '../src/resource'
import { createJwtVerifier, JwksUnavailableError } from '../src/verify'
import { BASE } from './fixtures/harness'
import { clientKey } from './fixtures/keys'
import { API, machineSetup as setup } from './fixtures/machines'
import { type Auth, provider, signedInTokens, type Tokens } from './fixtures/oidc'

afterEach(() => vi.unstubAllGlobals())

/** Serves an auth instance's routes to code that uses `fetch`, or an outage. */
function serve(auth: Auth, down: () => boolean = () => false) {
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    if (down()) throw new TypeError('fetch failed')
    return auth.handler(new Request(url, { ...init, redirect: 'follow' }))
  })
}

describe('the guard with the provider, as the MCP guide sets them up', () => {
  const guardFor = (typ?: readonly ('at+jwt' | 'client+jwt')[]) =>
    createResourceGuard({
      resource: API,
      issuer: `${BASE}/api/auth`,
      jwksUrl: `${BASE}/api/auth/jwks`,
      allowInsecureUrl: true,
      ...(typ ? { typ } : {}),
    })
  const request = (token: string, scheme = 'Bearer', headers = {}) =>
    new Request(API, { headers: { authorization: `${scheme} ${token}`, ...headers } })

  it('lets a token in with the default issuer, which discovery is found under', async () => {
    // Arrange
    const { auth, cookie } = await provider({ resources: [API] })
    serve(auth)
    const { tokens } = await signedInTokens(auth, cookie, { resource: API })
    const wellKnown = wellKnownHandler(auth)

    // Act
    const result = await guardFor().check(request(tokens.access_token))
    const root = await wellKnown(
      new Request(`${BASE}/.well-known/oauth-authorization-server/api/auth`),
    )
    const elsewhere = await wellKnown(
      new Request(`${BASE}/.well-known/oauth-authorization-server/other`),
    )

    // Assert
    expect(result.ok).toBe(true)
    expect(await root?.json()).toMatchObject({ issuer: `${BASE}/api/auth` })
    expect(elsewhere).toBeNull()
  })

  it('takes machine clients too when both types are listed', async () => {
    // Arrange
    const { auth, ask } = await setup()
    serve(auth)
    const { access_token } = (await (
      await ask('/oauth2/token', { resource: API })
    ).json()) as Tokens

    // Act
    const users = await guardFor().check(request(access_token))
    const both = await guardFor(['at+jwt', 'client+jwt']).check(request(access_token))

    // Assert
    expect([users.ok, both.ok]).toEqual([false, true])
  })

  it('asks for a fresh proof of the key a token is bound to', async () => {
    // Arrange
    const { auth, ask } = await setup()
    serve(auth)
    const key = await clientKey()
    const dpop = await key.proof('POST', `${BASE}/api/auth/oauth2/token`)
    const answer = await ask('/oauth2/token', { resource: API }, { dpop })
    const { access_token: token } = (await answer.json()) as Tokens
    const guard = guardFor(['client+jwt'])
    const proof = await key.proof('GET', API, token)
    const thief = await (await clientKey()).proof('GET', API, token)

    // Act
    const results = [
      await guard.check(request(token, 'DPoP', { dpop: proof })),
      await guard.check(request(token, 'DPoP', { dpop: proof })),
      await guard.check(request(token)),
      await guard.check(request(token, 'DPoP', { dpop: thief })),
    ]

    // Assert
    expect(results.map((result) => result.ok)).toEqual([true, false, false, false])
  })

  it('answers 503 when the keys can not be fetched, and reports it', async () => {
    // Arrange
    const { auth, cookie } = await provider({ resources: [API] })
    const { tokens } = await signedInTokens(auth, cookie, { resource: API })
    serve(auth, () => true)
    const seen: Error[] = []
    const options = { jwksUrl: `${BASE}/api/auth/jwks`, issuer: `${BASE}/api/auth` }
    const verify = createJwtVerifier({
      ...options,
      audience: API,
      typ: 'at+jwt',
      allowInsecureUrl: true,
      onError: (error) => seen.push(error),
    })

    // Act
    const result = await guardFor().check(request(tokens.access_token))
    const direct = verify(tokens.access_token)

    // Assert
    await expect(direct).rejects.toBeInstanceOf(JwksUnavailableError)
    expect(seen).toHaveLength(1)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.response.status).toBe(503)
    expect(result.response.headers.get('retry-after')).toBe('30')
  })
})
