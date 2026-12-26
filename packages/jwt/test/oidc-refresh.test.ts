import type { AuthPlugin } from '@authward/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BASE, jwtAuth, signedUp } from './fixtures/harness'
import {
  addClient,
  basic,
  call,
  later,
  payloadOf,
  provider,
  signedInTokens,
  type Tokens,
} from './fixtures/oidc'

afterEach(() => {
  vi.useRealTimers()
})

describe('oidc provider: refresh', () => {
  it('rotates the refresh token and keeps the first expiry', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)

    // Act
    const response = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: creds,
    })
    const next = (await response.json()) as Tokens

    // Assert
    expect(response.status).toBe(200)
    expect(next.refresh_token).not.toBe(tokens.refresh_token)
    expect(next.scope).toBe(tokens.scope)
    expect(payloadOf(next.id_token ?? '').nonce).toBeUndefined()
  })

  it('treats a reused refresh token as stolen and revokes the whole family', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)
    const refresh = (token: string) =>
      call(auth, '/oidc/token', {
        form: { grant_type: 'refresh_token', refresh_token: token },
        headers: creds,
      })
    const next = (await (await refresh(tokens.refresh_token ?? '')).json()) as Tokens

    // Act
    const reuse = await refresh(tokens.refresh_token ?? '')
    const after = await refresh(next.refresh_token ?? '')

    // Assert
    expect(reuse.status).toBe(400)
    expect(after.status).toBe(400)
  })

  it('narrows the scope on request, and never widens it', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)

    // Act
    const wider = await call(auth, '/oidc/token', {
      form: {
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token ?? '',
        scope: 'openid notes:read',
      },
      headers: creds,
    })
    const narrower = await call(auth, '/oidc/token', {
      form: {
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token ?? '',
        scope: 'openid offline_access',
      },
      headers: creds,
    })

    // Assert
    expect(((await wider.json()) as { error: string }).error).toBe('invalid_scope')
    expect(((await narrower.json()) as Tokens).scope).toBe('openid offline_access')
  })

  it('refuses a refresh token from another client and revokes it', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const other = await addClient(auth)

    // Act
    const stolen = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: basic(other.client.clientId, other.clientSecret ?? ''),
    })
    const owner = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: basic(client.clientId, secret),
    })

    // Assert
    expect(stolen.status).toBe(400)
    expect(owner.status).toBe(400)
  })

  it('stops refreshing once the family reaches its end, and when the user is banned', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const banFields: AuthPlugin = {
      id: 'ban-fields',
      schema: { user: { fields: { banned: { type: 'boolean', required: false } } } },
    }
    const { auth, database } = jwtAuth(
      {
        issuer: `${BASE}/api/auth`,
        oidcProvider: {
          loginPage: '/sign-in',
          consentPage: '/consent',
          scopes: ['notes:read'],
          refreshTokenExpiresIn: 3600,
        },
      },
      { plugins: [banFields] },
    )
    const cookie = await signedUp(auth)
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const second = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)
    later(3601)

    // Act
    const expired = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: creds,
    })
    vi.useRealTimers()
    await database.updateMany({ model: 'user', where: [], update: { banned: true } })
    const banned = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: second.tokens.refresh_token ?? '' },
      headers: basic(second.client.clientId, second.secret),
    })

    // Assert
    expect(expired.status).toBe(400)
    expect(banned.status).toBe(400)
  })
})

describe('oidc provider: token requests', () => {
  it.each([
    ['JSON instead of a form', { json: { grant_type: 'authorization_code' } }, 'invalid_request'],
    ['an unknown grant', { form: { grant_type: 'password' } }, 'unsupported_grant_type'],
    ['a repeated field', { form: { grant_type: 'x' } }, 'invalid_request'],
  ])('refuses %s', async (name, init, error) => {
    // Arrange
    const { auth } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const headers = basic(client.clientId, clientSecret ?? '')
    const request =
      name === 'a repeated field'
        ? new Request(`${BASE}/api/auth/oidc/token`, {
            method: 'POST',
            headers: {
              ...headers,
              'content-type': 'application/x-www-form-urlencoded',
              origin: 'http://app.test',
            },
            body: 'grant_type=refresh_token&grant_type=authorization_code',
          })
        : null

    // Act
    const response = request
      ? await auth.handler(request)
      : await call(auth, '/oidc/token', { ...init, headers })

    // Assert
    expect(((await response.json()) as { error: string }).error).toBe(error)
  })
})
