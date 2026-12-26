import { describe, expect, it } from 'vitest'
import {
  addClient,
  authorize,
  basic,
  call,
  params,
  payloadOf,
  provider,
  signedInTokens,
} from './fixtures/oidc'

describe('oidc provider: callbacks', () => {
  it('adds claims to each token, and never lets them replace its own', async () => {
    // Arrange
    const seen: string[] = []
    const { auth, cookie } = await provider({
      claimsSupported: ['roles'],
      getIdTokenClaims: ({ user, client }) => {
        seen.push(`${user.email} ${client.name}`)
        return { roles: ['admin'], sub: 'evil', aud: 'evil', acr: 'evil' }
      },
      getAccessTokenClaims: async () => ({ tenant: 't1', scope: 'admin', cnf: { jkt: 'x' } }),
      getUserinfoClaims: () => ({ plan: 'pro', email: 'evil@test' }),
    })

    // Act
    const { client, tokens } = await signedInTokens(auth, cookie)
    const headers = { authorization: `Bearer ${tokens.access_token}` }
    const userinfo = await (await call(auth, '/oidc/userinfo', { headers })).json()
    const doc = await (await call(auth, '/.well-known/openid-configuration')).json()

    // Assert
    const id = payloadOf(tokens.id_token ?? '')
    const access = payloadOf(tokens.access_token)
    expect(seen).toEqual(['ada@example.com Notes app'])
    expect(id).toMatchObject({ roles: ['admin'], aud: client.clientId })
    expect(id.sub).not.toBe('evil')
    expect(id.acr).toBeUndefined()
    expect(access).toMatchObject({ tenant: 't1', scope: tokens.scope })
    expect(access.cnf).toBeUndefined()
    expect(userinfo).toMatchObject({ plan: 'pro', email: 'ada@example.com' })
    expect((doc as { claims_supported: string[] }).claims_supported).toContain('roles')
  })

  it('lets authorize turn a user away, and end access they had', async () => {
    // Arrange
    let staff = true
    const { auth, cookie } = await provider({ authorize: () => staff })
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    staff = false

    // Act
    const { location } = await authorize(auth, await params(client.clientId), cookie)
    const refresh = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: basic(client.clientId, secret),
    })

    // Assert
    expect(new URL(location).searchParams.get('error')).toBe('access_denied')
    expect(refresh.status).toBe(400)
  })
})

describe('oidc provider: client secrets and algorithms', () => {
  const introspect = async (
    auth: Awaited<ReturnType<typeof provider>>['auth'],
    id: string,
    secret: string,
  ) =>
    (await call(auth, '/oidc/introspect', { form: { token: 'x' }, headers: basic(id, secret) }))
      .status

  it('replaces a secret at once, or with an overlap', async () => {
    // Arrange
    const { auth } = await provider()
    const created = await addClient(auth)
    const { clientId } = created.client
    const first = created.clientSecret ?? ''

    // Act
    const second = await auth.api.rotateOidcClientSecret({ body: { clientId, overlap: 3600 } })
    const during = [
      await introspect(auth, clientId, first),
      await introspect(auth, clientId, second.clientSecret ?? ''),
    ]
    const third = await auth.api.rotateOidcClientSecret({ body: { clientId } })
    const after = [
      await introspect(auth, clientId, second.clientSecret ?? ''),
      await introspect(auth, clientId, third.clientSecret ?? ''),
    ]

    // Assert
    expect(during).toEqual([200, 200])
    expect(after).toEqual([401, 200])
  })

  it('signs ID tokens with the algorithm the client asked for, and access tokens with its own', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    await auth.api.updateOidcClient({
      body: { clientId: client.clientId, idTokenAlgorithm: 'RS256' },
    })
    const algOf = (token: string | undefined) =>
      (JSON.parse(atob(token?.split('.')[0] ?? '')) as { alg: string }).alg

    // Act
    const jwks = (await (await call(auth, '/jwks')).json()) as { keys: { alg: string }[] }
    const response = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: basic(client.clientId, secret),
    })
    const next = (await response.json()) as typeof tokens
    const doc = await (await call(auth, '/.well-known/openid-configuration')).json()

    // Assert
    expect(jwks.keys.map((key) => key.alg).sort()).toEqual(['ES256', 'RS256'])
    expect(algOf(tokens.id_token)).toBe('ES256')
    expect(algOf(next.id_token)).toBe('RS256')
    expect(algOf(next.access_token)).toBe('ES256')
    expect(doc).toMatchObject({
      id_token_signing_alg_values_supported: expect.arrayContaining(['ES256', 'RS256']),
    })
  })
})
