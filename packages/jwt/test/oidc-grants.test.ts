import { afterEach, describe, expect, it, vi } from 'vitest'
import { BASE, jwtAuth } from './fixtures/harness'
import {
  type Auth,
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
  signedInTokens,
  type Tokens,
  VERIFIER,
} from './fixtures/oidc'

afterEach(() => vi.useRealTimers())

const refresh = (
  auth: Auth,
  token: string | undefined,
  headers: Record<string, string>,
  extra: Record<string, string> = {},
) =>
  call(auth, '/oidc/token', {
    form: { grant_type: 'refresh_token', refresh_token: token ?? '', ...extra },
    headers,
  })

describe('oidc provider: refresh tokens', () => {
  it('survive a planned rotation of the app secret', async () => {
    // Arrange
    const { auth, cookie, database } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)
    const rotated = jwtAuth(
      {
        oidcProvider: { loginPage: '/sign-in', consentPage: '/consent', scopes: ['notes:read'] },
      },
      {
        database,
        secret: 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8',
        previousSecrets: ['k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'],
      },
    ).auth as unknown as Auth

    // Act
    const response = await refresh(rotated, tokens.refresh_token, creds)
    const next = (await response.json()) as Tokens
    const form = { token: next.refresh_token ?? '' }
    const known = await call(rotated, '/oidc/introspect', { form, headers: creds })
    await call(rotated, '/oidc/revoke', { form, headers: creds })
    const gone = await call(rotated, '/oidc/introspect', { form, headers: creds })

    // Assert
    expect(response.status).toBe(200)
    expect(await known.json()).toMatchObject({ active: true })
    expect(await gone.json()).toEqual({ active: false })
  })

  it('keep the whole grant when one refresh asks for less', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)

    // Act
    const small = await refresh(auth, tokens.refresh_token, creds, { scope: 'openid' })
    const narrowed = (await small.json()) as Tokens
    const full = (await (await refresh(auth, narrowed.refresh_token, creds)).json()) as Tokens

    // Assert
    expect(narrowed.scope).toBe('openid')
    expect(full.scope).toBe(tokens.scope)
  })

  it('let at most one of two parallel uses win, and leave no live token behind', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)

    // Act
    const both = await Promise.all([
      refresh(auth, tokens.refresh_token, creds),
      refresh(auth, tokens.refresh_token, creds),
    ])
    const won = both.filter((response) => response.status === 200)
    const next = (await won[0]?.json()) as Tokens | undefined
    const later = await refresh(auth, next?.refresh_token, creds)

    // Assert
    expect(won.length).toBeLessThanOrEqual(1)
    expect(later.status).toBe(400)
  })

  it('use one row for a sign-in however often it is refreshed, gone once it ends', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, cookie, database } = await provider({ refreshTokenExpiresIn: 3600 })
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)
    let token = tokens.refresh_token

    // Act
    for (let turn = 0; turn < 5; turn++)
      token = ((await (await refresh(auth, token, creds)).json()) as Tokens).refresh_token
    const during = await database.count({ model: 'oidcGrant' })
    later(7300)
    await auth.api.purgeExpired({})

    // Assert
    expect(during).toBe(1)
    expect(await database.count({ model: 'oidcGrant' })).toBe(0)
    expect(await database.count({ model: 'oidcAuthorization' })).toBe(0)
  })
})

describe('oidc provider: a code used twice', () => {
  it('leaves nothing alive, even when the second use comes during the first', async () => {
    // Arrange
    const { auth, cookie, database } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const creds = basic(client.clientId, clientSecret ?? '')
    const code = await codeFor(auth, cookie, await params(client.clientId))
    const create = database.create.bind(database)
    let second: Response | undefined
    vi.spyOn(database, 'create').mockImplementation(async (args) => {
      // The attacker's copy arrives after the code was claimed, before its sign-in is stored.
      if (args.model === 'oidcGrant') second = await exchange(auth, { code }, creds)
      return create(args)
    })

    // Act
    const first = await exchange(auth, { code }, creds)

    // Assert
    expect([first.status, second?.status]).toEqual([400, 400])
    const grants = await database.findMany({ model: 'oidcGrant' })
    expect(grants.map((grant) => grant.status)).toEqual(['revoked'])
  })

  it('cuts off the access token of the first use at userinfo', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const creds = basic(client.clientId, clientSecret ?? '')
    const code = await codeFor(auth, cookie, await params(client.clientId, { scope: 'openid' }))
    const tokens = (await (await exchange(auth, { code }, creds)).json()) as Tokens
    const ask = () =>
      call(auth, '/oidc/userinfo', { headers: { authorization: `Bearer ${tokens.access_token}` } })

    // Act
    const before = await ask()
    await exchange(auth, { code }, creds)
    const after = await ask()

    // Assert
    expect([before.status, after.status]).toEqual([200, 401])
  })

  it('works without redirect_uri, but not with a wrong one', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const headers = basic(client.clientId, clientSecret ?? '')
    const query = await params(client.clientId)
    const form = { grant_type: 'authorization_code', code_verifier: VERIFIER }

    // Act
    const without = await call(auth, '/oidc/token', {
      form: { ...form, code: await codeFor(auth, cookie, query) },
      headers,
    })
    const wrong = await exchange(
      auth,
      { code: await codeFor(auth, cookie, query), redirect_uri: 'https://client.test/other' },
      headers,
    )

    // Assert
    expect([without.status, wrong.status]).toEqual([200, 400])
  })
})

describe('oidc provider: access that was taken away', () => {
  it('drops a scope the provider no longer has from the next refresh', async () => {
    // Arrange
    const { auth, cookie, database } = await provider()
    const extra = { scope: 'openid offline_access notes:read' }
    const { client, secret, tokens } = await signedInTokens(auth, cookie, extra)
    const without = jwtAuth(
      { oidcProvider: { loginPage: '/sign-in', consentPage: '/consent' } },
      { database },
    ).auth as unknown as Auth

    // Act
    const response = await refresh(without, tokens.refresh_token, basic(client.clientId, secret))

    // Assert
    const next = (await response.json()) as Tokens
    expect(next.scope).toBe('openid offline_access')
    expect(payloadOf(next.access_token).scope).toBe('openid offline_access')
  })

  it('refuses consent to a request made before the client lost a scope', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    const { location } = await authorize(auth, await params(client.clientId), cookie)
    const consentRequest = new URL(location, BASE).searchParams.get('consent_request') ?? ''
    await auth.api.updateOidcClient({ body: { clientId: client.clientId, scopes: ['openid'] } })

    // Act
    const answer = await call(auth, '/oidc/consent', {
      cookie,
      json: { consentRequest, accept: true },
    })

    // Assert
    expect(answer.status).toBe(400)
  })
})
