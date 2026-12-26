import { describe, expect, it } from 'vitest'
import { addClient, call, codeFor, exchange, params, provider, type Tokens } from './fixtures/oidc'

const SPA = { origin: 'https://spa.example.org' }
const open = (response: Response) => response.headers.get('access-control-allow-origin')

describe('oidc provider: browser apps on another site', () => {
  it('signs a single-page app in: discovery, keys, code, userinfo, refresh and revoke', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth, 'public')
    const code = await codeFor(auth, cookie, await params(client.clientId))
    const form = { client_id: client.clientId }

    // Act
    const token = await exchange(auth, { code, ...form }, SPA)
    const tokens = (await token.json()) as Tokens
    const bearer = { authorization: `Bearer ${tokens.access_token}`, ...SPA }
    const answers = [
      token,
      await call(auth, '/.well-known/openid-configuration', { headers: SPA }),
      await call(auth, '/.well-known/oauth-authorization-server', { headers: SPA }),
      await call(auth, '/jwks', { headers: SPA }),
      await call(auth, '/oidc/userinfo', { headers: bearer }),
      await call(auth, '/oidc/userinfo', { method: 'POST', headers: bearer }),
      await call(auth, '/oidc/revoke', {
        form: { ...form, token: tokens.refresh_token ?? '' },
        headers: SPA,
      }),
    ]

    // Assert
    expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 200))
    expect(answers.map(open)).toEqual(answers.map(() => '*'))
    expect(answers.some((a) => a.headers.has('access-control-allow-credentials'))).toBe(false)
  })

  it.each(['/oidc/token', '/oidc/register', '/oidc/userinfo', '/oidc/revoke', '/oidc/par'])(
    'answers the preflight for %s',
    async (path) => {
      // Arrange
      const { auth } = await provider({ dynamicRegistration: {} })

      // Act
      const response = await call(auth, path, { method: 'OPTIONS', headers: SPA })

      // Assert
      expect(response.status).toBe(204)
      expect(open(response)).toBe('*')
    },
  )

  it('keeps the routes that use the session closed to other sites', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const json = { consentRequest: 'x', accept: true }

    // Act
    const consent = await call(auth, '/oidc/consent', { cookie, json, headers: SPA })
    const revoke = await call(auth, '/oidc/consents/revoke', {
      cookie,
      json: { clientId: 'x' },
      headers: SPA,
    })

    // Assert
    expect([consent.status, revoke.status]).toEqual([403, 403])
    expect([open(consent), open(revoke)]).toEqual([null, null])
  })
})
