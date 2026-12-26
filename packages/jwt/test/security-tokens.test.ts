import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProofMemory, DPOP_WINDOW, verifyDpopProof } from '../src/dpop'
import { createResourceGuard } from '../src/resource'
import { createJwtVerifier } from '../src/verify'
import { BASE } from './fixtures/harness'
import { clientKey } from './fixtures/keys'
import { API, machineSetup } from './fixtures/machines'
import {
  addClient,
  authorize,
  basic,
  call,
  codeFor,
  exchange,
  later,
  params,
  provider,
  REDIRECT,
  type Tokens,
} from './fixtures/oidc'

const ISSUER = `${BASE}/api/auth`
const ASSERTION = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('private_key_jwt hardening (Med #11)', () => {
  it('handles non-string sub without 500, enforces canonical JWT, jti, typ, and per-endpoint aud', async () => {
    const { auth } = await provider()
    const key = await clientKey()
    const { client } = await auth.api.createOidcClient({
      body: {
        name: 'Bank',
        type: 'confidential',
        redirectURIs: [REDIRECT],
        scopes: ['openid'],
        jwks: key.jwks,
      },
    })
    const id = client.clientId
    const pair = await generateKeyPair('ES256', { extractable: true })
    const jwk = await exportJWK(pair.publicKey)
    const introspectWith = (client_assertion: string) =>
      call(auth, '/oidc/introspect', {
        form: { token: 'x', client_assertion_type: ASSERTION, client_assertion },
      })

    const numSub = await new SignJWT({ sub: 12345 as unknown as string })
      .setProtectedHeader({ alg: 'ES256' })
      .setExpirationTime('2m')
      .sign(pair.privateKey)
    expect((await introspectWith(numSub)).status).toBe(401)

    const valid = await key.assertion(id, `${ISSUER}/oidc/introspect`)
    expect((await introspectWith(`${valid}=`)).status).toBe(401)
    expect((await introspectWith(await key.assertion(id, `${ISSUER}/oidc/token`))).status).toBe(401)
    expect((await introspectWith(valid)).status).toBe(200)

    await auth.api.updateOidcClient({
      body: { clientId: id, jwks: { keys: [{ ...jwk, kty: 'EC', alg: 'ES256' }] } },
    })
    const signCustom = (typ: string | undefined, jti: unknown = crypto.randomUUID()) =>
      new SignJWT({ jti: jti as string })
        .setProtectedHeader({ alg: 'ES256', ...(typ ? { typ } : {}) })
        .setIssuer(id)
        .setSubject(id)
        .setAudience(`${ISSUER}/oidc/introspect`)
        .setIssuedAt()
        .setExpirationTime('2m')
        .sign(pair.privateKey)

    expect((await introspectWith(await signCustom('at+jwt'))).status).toBe(401)
    expect((await introspectWith(await signCustom('dpop+jwt'))).status).toBe(401)
    expect((await introspectWith(await signCustom('JWT', 999))).status).toBe(401)
    expect((await introspectWith(await signCustom('JWT', 'a'.repeat(256)))).status).toBe(401)
    expect((await introspectWith(await signCustom('client-authentication+jwt'))).status).toBe(200)
  })
})

describe('Reauthentication note expiry, session binding & ms precision (Med #12)', () => {
  it('rejects same-second old session via ms precision + prior sid and expires stale reauth notes', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-01T12:00:00.100Z') })
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth, 'confidential', { skipConsent: true })

    vi.setSystemTime(new Date('2026-06-01T12:00:00.500Z'))
    const { location } = await authorize(
      auth,
      await params(client.clientId, { prompt: 'login' }),
      cookie,
    )
    const back = new URL(location, BASE).searchParams.get('callbackURL') ?? ''
    const path = back.slice(`${BASE}/api/auth`.length)

    const sameSecondReuse = await call(auth, path, { cookie })
    expect(
      new URL(sameSecondReuse.headers.get('location') ?? '', BASE).searchParams.get('error'),
    ).toBe('login_required')

    later(660)
    const freshSignIn = await call(auth, '/sign-in/email', {
      json: { email: 'ada@example.com', password: 'correct horse battery' },
    })
    const freshCookie = freshSignIn.headers
      .getSetCookie()
      .map((h) => h.slice(0, h.indexOf(';')))
      .join('; ')
    const stale = await call(auth, path, { cookie: freshCookie })
    expect(stale.headers.get('location')).toMatch(/^\/sign-in/)

    const malformed = await authorize(
      auth,
      await params(client.clientId, { prompt: 'login', authward_login_after: 'garbage' }),
      cookie,
    )
    const replaced = new URL(malformed.location, BASE).searchParams.get('callbackURL') ?? ''
    expect(new URL(replaced).searchParams.get('authward_login_after')).not.toBe('garbage')
  })
})

describe('DPoP replay TTL, htu validation, proofMemory cap & algorithms validation (Low #5)', () => {
  it('rejects htu with query or fragment, enforces per-jkt cap, uses DPOP_WINDOW*2+2 TTL, and validates algorithms', async () => {
    const key = await clientKey()
    const now = new Date()
    const withQuery = await key.proof('GET', 'https://api.test/v1?x=1')
    const withFrag = await key.proof('GET', 'https://api.test/v1#frag')
    const clean = await key.proof('GET', 'https://api.test/v1')

    expect(
      await verifyDpopProof({
        proof: withQuery,
        method: 'GET',
        url: 'https://api.test/v1?x=1',
        now,
      }),
    ).toBeNull()
    expect(
      await verifyDpopProof({ proof: withFrag, method: 'GET', url: 'https://api.test/v1', now }),
    ).toBeNull()
    expect(
      await verifyDpopProof({ proof: clean, method: 'GET', url: 'https://api.test/v1?x=1', now }),
    ).not.toBeNull()

    const memory = createProofMemory(2, 10)
    expect(await memory('noisy:1', 60)).toBe(true)
    expect(await memory('noisy:2', 60)).toBe(true)
    expect(await memory('noisy:3', 60)).toBe(false)
    expect(await memory('victim:1', 60)).toBe(true)

    expect(() =>
      createJwtVerifier({
        jwksUrl: 'https://id.test/jwks',
        issuer: BASE,
        audience: BASE,
        algorithms: [],
      }),
    ).toThrow(TypeError)
    expect(() =>
      createJwtVerifier({
        jwksUrl: 'https://id.test/jwks',
        issuer: BASE,
        audience: BASE,
        algorithms: ['HS256' as never],
      }),
    ).toThrow(TypeError)

    const { auth, ask } = await machineSetup()
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) =>
      auth.handler(new Request(url, { ...init, redirect: 'follow' })),
    )
    const dpop = await key.proof('POST', `${ISSUER}/oauth2/token`)
    const { access_token } = (await (
      await ask('/oauth2/token', { resource: API }, { dpop })
    ).json()) as Tokens
    const ttls: number[] = []
    const guard = createResourceGuard({
      resource: API,
      issuer: ISSUER,
      jwksUrl: `${ISSUER}/jwks`,
      typ: 'client+jwt',
      allowInsecureUrl: true,
      claimProof: async (_id, seconds) => {
        ttls.push(seconds)
        return true
      },
    })
    const res = await guard.check(
      new Request(API, {
        headers: {
          authorization: `DPoP ${access_token}`,
          dpop: await key.proof('GET', API, access_token),
        },
      }),
    )
    expect(res.ok).toBe(true)
    expect(ttls).toEqual([DPOP_WINDOW * 2 + 2])
  })
})

describe('POST /oidc/logout sealed handle & POST /oidc/authorize duplicate params (Low #6)', () => {
  it('does not leak id_token_hint in POST /oidc/logout redirect URL and consumes handle once', async () => {
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth, 'confidential', { skipConsent: true })
    const code = await codeFor(auth, cookie, await params(client.clientId))
    const { id_token } = (await (
      await exchange(auth, { code }, basic(client.clientId, clientSecret ?? ''))
    ).json()) as Tokens

    const posted = await call(auth, '/oidc/logout', {
      form: { id_token_hint: id_token ?? '' },
      headers: { origin: 'https://client.test' },
    })
    const location = posted.headers.get('location') ?? ''
    expect(posted.status).toBe(303)
    expect(location).not.toContain('id_token_hint')
    expect(location).not.toContain(id_token ?? 'missing')

    const follow = await call(auth, location.slice(`${BASE}/api/auth`.length), { cookie })
    expect(follow.status).toBe(302)
    expect(await (await call(auth, '/get-session', { cookie })).json()).toBeNull()
    const replay = await call(auth, location.slice(`${BASE}/api/auth`.length))
    expect(replay.status).toBe(400)
  })

  it('rejects duplicate form parameters on POST /oidc/authorize with HTTP 400', async () => {
    const { auth } = await provider()
    const { client } = await addClient(auth)
    const raw = new URLSearchParams(await params(client.clientId))
    raw.append('scope', 'admin')

    const res = await auth.handler(
      new Request(`${BASE}/api/auth/oidc/authorize`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://client.test',
        },
        body: raw.toString(),
      }),
    )

    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_request' })
  })
})
