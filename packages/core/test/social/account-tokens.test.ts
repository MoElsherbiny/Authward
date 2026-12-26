import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearJwksCache } from '../../src/oauth/id-token'
import { request } from '../fixtures/email-auth'
import { ada, by, signedIn } from '../fixtures/google-user'
import { signInWith } from '../fixtures/oauth-auth'

afterEach(() => {
  clearJwksCache()
  vi.useRealTimers()
})

/** Posts an ID token, as One Tap and native apps do. */
async function oneTap(
  app: Awaited<ReturnType<typeof signedIn>>,
  extra: Record<string, unknown> = {},
) {
  const now = Math.floor(Date.now() / 1000)
  const idToken = {
    token: await app.mock.signIdToken({
      iss: 'https://accounts.google.com',
      aud: app.mock.clientId,
      sub: ada.sub,
      email: ada.email,
      email_verified: true,
      exp: now + 300,
      iat: now,
      nonce: 'n',
      ...extra,
    }),
    nonce: 'n',
  }
  const post = () => app.auth.handler(request('/sign-in/social', { body: { ...by, idToken } }))
  return post
}

describe('stored provider tokens', () => {
  it('survive a One Tap sign-in, which brings no access token', async () => {
    // Arrange
    const app = await signedIn()
    const before = { ...app.account() }

    // Act
    const response = await (await oneTap(app))()

    // Assert
    expect(response.status).toBe(200)
    expect(app.account()).toMatchObject({
      accessToken: before.accessToken,
      refreshToken: before.refreshToken,
      scope: before.scope,
    })
    expect((await app.token()).accessToken).toMatch(/^at-/)
  })

  it('keep a wider grant when a plain sign-in brings a narrower one', async () => {
    // Arrange
    const app = await signedIn()
    const row = app.account()
    row.scope = 'openid,email,profile,calendar'
    const before = row.accessToken

    // Act
    await signInWith(app.auth, app.mock, ada, by)

    // Assert
    expect(app.account()).toMatchObject({ accessToken: before, scope: row.scope })
  })

  it('are refreshed when only the refresh token is stored', async () => {
    // Arrange
    const app = await signedIn()
    Object.assign(app.account(), { accessToken: null, accessTokenExpiresAt: null })

    // Act
    const result = await app.token()

    // Assert
    expect(result.accessToken).toMatch(/^at-/)
  })

  it('answer ACCESS_TOKEN_NOT_FOUND when nothing usable is stored', async () => {
    // Arrange
    const app = await signedIn()
    Object.assign(app.account(), { accessToken: null, refreshToken: null })

    // Act
    const failed = await app.token().catch((error: unknown) => error)

    // Assert
    expect(failed).toMatchObject({ code: 'ACCESS_TOKEN_NOT_FOUND' })
  })
})

describe('refreshing at the same time', () => {
  it('uses a single-use refresh token once for parallel calls', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const app = await signedIn()
    vi.setSystemTime(Date.now() + 3_600_000)

    // Act
    const results = await Promise.all([app.token(), app.token(), app.token()])

    // Assert
    const refreshes = app.mock.requests.filter((r) => r.body?.get('grant_type') === 'refresh_token')
    expect(refreshes).toHaveLength(1)
    expect(new Set(results.map((result) => result.accessToken)).size).toBe(1)
  })

  it('takes the tokens another server stored when its own refresh is refused', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const app = await signedIn()
    const other = await app.auth.$context
    vi.setSystemTime(Date.now() + 3_600_000)
    const { tokenColumns } = await import('../../src/oauth/token-store')
    const inner = app.mock.fetch
    const fetchSpy = vi.spyOn(other.resolved, 'fetch').mockImplementation(async (url, init) => {
      if (!(init?.body instanceof URLSearchParams)) return inner(url, init)
      const tokens = {
        accessToken: 'at-from-other-server',
        refreshToken: 'rt-2',
        idToken: undefined,
        accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
        refreshTokenExpiresAt: undefined,
        scopes: [],
        tokenType: undefined,
        raw: {},
      }
      Object.assign(app.account(), await tokenColumns(other, tokens))
      return Response.json({ error: 'invalid_grant' }, { status: 400 })
    })

    // Act
    const result = await app.token()

    // Assert
    expect(fetchSpy).toHaveBeenCalled()
    expect(result.accessToken).toBe('at-from-other-server')
  })
})

describe('an ID token sent to sign-in', () => {
  it('works once, so a copy from a log is useless', async () => {
    // Arrange
    const app = await signedIn()
    const post = await oneTap(app)

    // Act
    const first = await post()
    const replay = await post()

    // Assert
    expect(first.status).toBe(200)
    expect(((await replay.json()) as { code: string }).code).toBe('INVALID_ID_TOKEN')
  })

  it('cannot be replayed with non-canonical base64url padding or spare trailing bits', async () => {
    // Arrange
    const app = await signedIn()
    const now = Math.floor(Date.now() / 1000)
    const token = await app.mock.signIdToken({
      iss: 'https://accounts.google.com',
      aud: app.mock.clientId,
      sub: ada.sub,
      email: ada.email,
      email_verified: true,
      exp: now + 300,
      iat: now,
      nonce: 'n',
    })
    const [h, p, s = ''] = token.split('.')
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const idx = alphabet.indexOf(s.at(-1) ?? 'A')
    const mutatedSig = `${s.slice(0, -1)}${alphabet[idx ^ 1]}`
    const send = (t: string) =>
      app.auth.handler(
        request('/sign-in/social', { body: { ...by, idToken: { token: t, nonce: 'n' } } }),
      )

    // Act
    const first = await send(token)
    const padded = await send(`${h}.${p}.${s}==`)
    const tweaked = await send(`${h}.${p}.${mutatedSig}`)

    // Assert
    expect(first.status).toBe(200)
    expect(((await padded.json()) as { code: string }).code).toBe('INVALID_ID_TOKEN')
    expect(((await tweaked.json()) as { code: string }).code).toBe('INVALID_ID_TOKEN')
  })

  it('never stores an accessToken or refreshToken unless at_hash proves it matches the ID token', async () => {
    // Arrange
    const app = await signedIn()
    const before = { ...app.account() }
    const now = Math.floor(Date.now() / 1000)
    const makeToken = (extra: Record<string, unknown>) =>
      app.mock.signIdToken({
        iss: 'https://accounts.google.com',
        aud: app.mock.clientId,
        sub: ada.sub,
        email: ada.email,
        email_verified: true,
        exp: now + 300,
        iat: now,
        nonce: 'n',
        ...extra,
      })

    // Act: no at_hash -> signs in, does NOT overwrite stored tokens with untrusted input
    const noHashToken = await makeToken({})
    const okNoHash = await app.auth.handler(
      request('/sign-in/social', {
        body: {
          ...by,
          idToken: {
            token: noHashToken,
            nonce: 'n',
            accessToken: 'attacker-at',
            refreshToken: 'attacker-rt',
          },
        },
      }),
    )

    // Act: mismatched at_hash -> refused
    const badHashToken = await makeToken({ at_hash: 'wrong-hash-value' })
    const badHash = await app.auth.handler(
      request('/sign-in/social', {
        body: {
          ...by,
          idToken: { token: badHashToken, nonce: 'n', accessToken: 'attacker-at' },
        },
      }),
    )

    // Assert
    expect(okNoHash.status).toBe(200)
    expect(app.account().accessToken).toBe(before.accessToken)
    expect(app.account().refreshToken).toBe(before.refreshToken)
    expect(((await badHash.json()) as { code: string }).code).toBe('INVALID_ID_TOKEN')
  })
})
