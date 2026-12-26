import { afterEach, describe, expect, it, vi } from 'vitest'
import { jwt } from '../src/plugin'
import { BASE, jwtAuth, signedUp } from './fixtures/harness'
import { clientKey } from './fixtures/keys'
import { API, machineSetup, OTHER } from './fixtures/machines'
import {
  addClient,
  authorize,
  basic,
  call,
  codeFor,
  exchange,
  later,
  params,
  payloadOf,
  provider,
  type Tokens,
} from './fixtures/oidc'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('RFC 8707 resource enforcement & audience isolation (High #13)', () => {
  it('rejects overlap between jwt.audience and configured resources at startup', () => {
    expect(() =>
      jwt({
        audience: API,
        clientCredentials: { scopes: ['read'], resources: [API] },
      }),
    ).toThrow(/audience|resource/i)
    expect(() =>
      jwt({
        audience: ['https://other.test', `${API}/`],
        oidcProvider: { loginPage: '/sign-in', consentPage: '/consent', resources: [API] },
      }),
    ).toThrow(/audience|resource/i)
  })

  it('rejects M2M token requests omitting resource when client/server resources are configured', async () => {
    const { ask } = await machineSetup()

    const omitted = await ask('/oauth2/token')
    const shared = await ask('/oidc/token')
    const allowed = await ask('/oauth2/token', { resource: API })

    expect(omitted.status).toBe(400)
    expect(await omitted.json()).toMatchObject({ error: 'invalid_target' })
    expect(shared.status).toBe(400)
    expect(await shared.json()).toMatchObject({ error: 'invalid_target' })
    expect(allowed.status).toBe(200)
    expect(payloadOf(((await allowed.json()) as Tokens).access_token).aud).toBe(API)
  })

  it('keeps OIDC at+jwt without resource scoped to issuer, never jwt.audience, and requires resource for API-only scopes', async () => {
    const appApi = 'https://app-api.test'
    const issuer = `${BASE}/api/auth`
    const { auth } = jwtAuth({
      issuer,
      audience: appApi,
      oidcProvider: {
        loginPage: '/sign-in',
        consentPage: '/consent',
        scopes: ['notes:read'],
        resources: [API, OTHER],
      },
    })
    const cookie = await signedUp(auth)
    const { client, clientSecret } = await addClient(auth as never)
    const code = await codeFor(
      auth as never,
      cookie,
      await params(client.clientId, { scope: 'openid notes:read' }),
    )
    const tokenRes = await exchange(
      auth as never,
      { code },
      basic(client.clientId, clientSecret ?? ''),
    )
    const tokens = (await tokenRes.json()) as Tokens
    const apiOnly = await authorize(
      auth as never,
      await params(client.clientId, { scope: 'notes:read' }),
      cookie,
    )

    expect(payloadOf(tokens.access_token).aud).toBe(issuer)
    expect(new URL(apiOnly.location).searchParams.get('error')).toBe('invalid_target')
  })
})

describe('clientIdMetadata jwks_uri allowlist, JWK validation, negative caching & rate limits (High #14)', () => {
  const ID = 'https://trusted.example/oauth/client.json'
  const WEB = 'https://trusted.example/callback'
  const DOC = { client_id: ID, client_name: 'Agent', redirect_uris: [WEB] }

  it('enforces allowedHosts on jwks_uri and rejects private/symmetric/empty remote JWKS', async () => {
    const requests: string[] = []
    const evilKeys = 'https://evil.example/jwks.json'
    const trustedKeys = 'https://trusted.example/jwks.json'
    let docBody: Record<string, unknown> = {
      ...DOC,
      token_endpoint_auth_method: 'private_key_jwt',
      jwks_uri: evilKeys,
    }
    let jwksBody: unknown = { keys: [{ kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'secret' }] }
    vi.stubGlobal('fetch', async (url: string) => {
      requests.push(String(url))
      return Response.json(String(url) === ID ? docBody : jwksBody)
    })

    const offHost = await provider({
      clientIdMetadata: { allowedHosts: ['trusted.example'], scopes: ['openid'] },
      resolveHost: async () => ['93.184.216.34'],
    })
    const offRes = await authorize(
      offHost.auth,
      await params(ID, { redirect_uri: WEB, scope: 'openid' }),
      offHost.cookie,
    )
    expect(offRes.response.status).toBe(400)
    expect(requests).toEqual([ID])

    for (const badJwks of [
      { keys: [{ kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'secret' }] },
      { keys: [{ kty: 'oct', k: 'sym' }] },
      { keys: [] },
    ]) {
      docBody = { ...DOC, token_endpoint_auth_method: 'private_key_jwt', jwks_uri: trustedKeys }
      jwksBody = badJwks
      const p = await provider({
        clientIdMetadata: { allowedHosts: ['trusted.example'], scopes: ['openid'] },
        resolveHost: async () => ['93.184.216.34'],
      })
      const r = await authorize(
        p.auth,
        await params(ID, { redirect_uri: WEB, scope: 'openid' }),
        p.cookie,
      )
      expect(r.response.status).toBe(400)
    }
  })

  it('negatively caches failed metadata fetches and rate-limits outbound fetches', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const key = await clientKey()
    let fetches = 0
    let fail = true
    vi.stubGlobal('fetch', async () => {
      fetches++
      return fail
        ? new Response(null, { status: 404 })
        : Response.json({ ...DOC, token_endpoint_auth_method: 'private_key_jwt', jwks: key.jwks })
    })
    const { auth, cookie } = await provider({
      clientIdMetadata: { scopes: ['openid'] },
      resolveHost: async () => ['93.184.216.34'],
    })
    const q = await params(ID, { redirect_uri: WEB, scope: 'openid' })

    const first = await authorize(auth, q, cookie)
    const second = await authorize(auth, q, cookie)
    expect([first.response.status, second.response.status]).toEqual([400, 400])
    expect(fetches).toBe(1)

    fail = false
    later(35)
    const recovered = await authorize(auth, q, cookie)
    expect(recovered.location).toMatch(/^\/consent/)
    expect(fetches).toBe(2)

    // Burst across distinct URLs must hit the outbound fetch rate limit without flooding fetch.
    fail = true
    let limited = 0
    for (let i = 0; i < 80; i++) {
      const url = `https://flood.example/client-${i}.json`
      const r = await authorize(
        auth,
        await params(url, { redirect_uri: WEB, scope: 'openid' }),
        cookie,
      )
      if (r.response.status === 503) limited++
    }
    expect(limited).toBeGreaterThan(0)
    expect(fetches).toBeLessThan(70)
  })
})

describe('Atomic PAR request_uri consumption (Med #13)', () => {
  it('issues at most one authorization code when two requests redeem the same request_uri concurrently', async () => {
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth, 'confidential', { skipConsent: true })
    const pushed = await call(auth, '/oidc/par', {
      form: await params(client.clientId),
      headers: basic(client.clientId, clientSecret ?? ''),
    })
    const { request_uri } = (await pushed.json()) as { request_uri: string }
    const query = { client_id: client.clientId, request_uri }

    const results = await Promise.all([
      authorize(auth, query, cookie),
      authorize(auth, query, cookie),
    ])
    const statuses = results.map((r) => r.response.status).sort()

    expect(statuses).toEqual([302, 400])
  })
})
