import { describe, expect, it, vi } from 'vitest'
import { get, tokenFor } from './fixtures/harness'
import { addClient, basic, call, later, provider, REDIRECT, signedInTokens } from './fixtures/oidc'

describe('oidc provider: logout requests at the edges', () => {
  const pageRequest = (html: string) =>
    /name="logout_request" value="([^"]+)"/.exec(html)?.[1] ?? ''

  it('goes to the login page when nobody is signed in and no address is named', async () => {
    // Arrange
    const { auth } = await provider()

    // Act
    const response = await call(auth, '/oidc/logout')

    // Assert
    expect(response.headers.get('location')).toBe('/sign-in')
  })

  it('asks first when the hint is a session token, not an ID token', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const hint = await tokenFor(auth, cookie)

    // Act
    const page = await call(auth, `/oidc/logout?id_token_hint=${hint}`, { cookie })
    const session = await (await get(auth, '/get-session', cookie)).json()

    // Assert
    expect(await page.text()).toContain('Sign out?')
    expect(session).not.toBeNull()
  })

  it('escapes the name of the app on the page', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await auth.api.createOidcClient({
      body: {
        name: `<script>"a"&'b'</script>`,
        type: 'public',
        redirectURIs: [REDIRECT],
        scopes: ['openid'],
      },
    })

    // Act
    const page = await call(auth, `/oidc/logout?client_id=${client.clientId}`, { cookie })
    const html = await page.text()

    // Assert
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;')
  })

  it('refuses a logout answer that is made up or too late', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, cookie } = await provider()
    const sealed = pageRequest(await (await call(auth, '/oidc/logout', { cookie })).text())
    const confirm = async (logout_request: string) =>
      (await call(auth, '/oidc/logout/confirm', { cookie, json: { logout_request } })).status

    // Act
    const madeUp = await confirm('made-up')
    later(601)
    const late = await confirm(sealed)
    vi.useRealTimers()

    // Assert
    expect(sealed).not.toBe('')
    expect([madeUp, late]).toEqual([400, 400])
  })
})

describe('oidc provider: revoking', () => {
  it('leaves the tokens of another client alone', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { tokens } = await signedInTokens(auth, cookie)
    const other = await addClient(auth)
    const headers = basic(other.client.clientId, other.clientSecret ?? '')

    // Act
    const revoke = await call(auth, '/oidc/revoke', {
      form: { token: tokens.refresh_token ?? '' },
      headers,
    })
    const bearer = { authorization: `Bearer ${tokens.access_token}` }

    // Assert
    expect(revoke.status).toBe(200)
    expect((await call(auth, '/oidc/userinfo', { headers: bearer })).status).toBe(200)
  })
})
