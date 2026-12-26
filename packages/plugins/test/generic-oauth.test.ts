import type { FetchFn } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { genericOAuth } from '../src/index'
import { Browser, pluginAuth } from './fixtures/harness'

const ISSUER = 'https://id.example/realms/main'

/** A tiny OAuth server: discovery, token and userinfo, with single-use codes. */
function fakeIssuer(userInfo: Record<string, unknown> = { sub: 'k-1', email: 'ada@example.com' }) {
  const codes = new Set<string>()
  const calls: string[] = []
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const fetch: FetchFn = async (input, init) => {
    const url = String(input)
    calls.push(url)
    if (url === `${ISSUER}/.well-known/openid-configuration`)
      return answer({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/auth`,
        token_endpoint: `${ISSUER}/token`,
        userinfo_endpoint: `${ISSUER}/userinfo`,
      })
    if (url === `${ISSUER}/token`) {
      const code = new URLSearchParams(init?.body as URLSearchParams | undefined).get('code') ?? ''
      if (!codes.delete(code)) return answer({ error: 'invalid_grant' }, 400)
      return answer({ access_token: 'at-1', token_type: 'Bearer', expires_in: 60 })
    }
    if (url === `${ISSUER}/userinfo`) return answer(userInfo)
    return answer({ error: 'not_found' }, 404)
  }
  const approve = (authorizationURL: string) => {
    const url = new URL(authorizationURL)
    const back = new URL(url.searchParams.get('redirect_uri') ?? '')
    codes.add('code-1')
    back.searchParams.set('code', 'code-1')
    back.searchParams.set('state', url.searchParams.get('state') ?? '')
    return `${back.pathname}${back.search}`.replace('/api/auth', '')
  }
  return { fetch, approve, calls }
}

describe('genericOAuth', () => {
  it('signs in through a provider found by discovery', async () => {
    // Arrange
    const issuer = fakeIssuer()
    const plugin = genericOAuth({
      config: [
        { providerId: 'keycloak', clientId: 'app', clientSecret: 's', discoveryUrl: ISSUER },
      ],
    })
    const { auth, events } = pluginAuth([plugin], { advanced: { fetch: issuer.fetch } })
    const browser = new Browser(auth)

    // Act
    const start = await browser.json<{ url: string }>('/sign-in/social', {
      body: { provider: 'keycloak', callbackURL: '/home' },
    })
    const back = await browser.call(issuer.approve(start.data.url))

    // Assert
    expect(start.data.url.startsWith(`${ISSUER}/auth?`)).toBe(true)
    expect(new URL(start.data.url).searchParams.get('scope')).toBe('openid email profile')
    expect(back.status).toBe(302)
    expect(back.headers.get('location')).toBe('/home')
    expect(browser.has('session_token')).toBe(true)
    expect(events.map((event) => event.type)).toContain('user.created')
    expect(issuer.calls.filter((url) => url.includes('.well-known'))).toHaveLength(1)
  })

  it('uses manual endpoints and a custom getUserInfo', async () => {
    // Arrange
    const issuer = fakeIssuer()
    const plugin = genericOAuth({
      config: [
        {
          providerId: 'corp',
          name: 'Corp SSO',
          clientId: 'app',
          clientSecret: 's',
          authorizationUrl: `${ISSUER}/auth`,
          tokenUrl: `${ISSUER}/token`,
          getUserInfo: async () => ({
            id: 'c-1',
            email: 'grace@example.com',
            emailVerified: true,
            name: 'Grace',
            image: undefined,
            raw: {},
          }),
        },
      ],
    })
    const { auth } = pluginAuth([plugin], { advanced: { fetch: issuer.fetch } })
    const browser = new Browser(auth)

    // Act
    const start = await browser.json<{ url: string }>('/sign-in/social', {
      body: { provider: 'corp' },
    })
    const back = await browser.call(issuer.approve(start.data.url))
    const session = await browser.json<{ user: { email: string } }>('/get-session')

    // Assert
    expect(back.headers.get('location')).toBe('/')
    expect(session.data.user.email).toBe('grace@example.com')
  })

  it('reads userinfo when the provider is plain OAuth', async () => {
    // Arrange
    const issuer = fakeIssuer({ sub: 'u-9', email: 'lin@example.com' })
    const plugin = genericOAuth({
      config: [
        {
          providerId: 'plain',
          clientId: 'app',
          clientSecret: 's',
          authorizationUrl: `${ISSUER}/auth`,
          tokenUrl: `${ISSUER}/token`,
          userInfoUrl: `${ISSUER}/userinfo`,
        },
      ],
    })
    const { auth } = pluginAuth([plugin], { advanced: { fetch: issuer.fetch } })
    const browser = new Browser(auth)

    // Act
    const start = await browser.json<{ url: string }>('/sign-in/social', {
      body: { provider: 'plain' },
    })
    await browser.call(issuer.approve(start.data.url))
    const session = await browser.json<{ user: { email: string } }>('/get-session')

    // Assert
    expect(new URL(start.data.url).searchParams.get('nonce')).toBeNull()
    expect(session.data.user.email).toBe('lin@example.com')
  })

  it('fails the sign-in when there is no way to read the user', async () => {
    // Arrange
    const issuer = fakeIssuer()
    const plugin = genericOAuth({
      config: [
        {
          providerId: 'blind',
          clientId: 'app',
          clientSecret: 's',
          authorizationUrl: `${ISSUER}/auth`,
          tokenUrl: `${ISSUER}/token`,
        },
      ],
    })
    const { auth } = pluginAuth([plugin], { advanced: { fetch: issuer.fetch } })
    const browser = new Browser(auth)

    // Act
    const start = await browser.json<{ url: string }>('/sign-in/social', {
      body: { provider: 'blind' },
    })
    const back = await browser.call(issuer.approve(start.data.url))

    // Assert
    expect(back.headers.get('location')).toContain('error=user_info_failed')
  })

  it.each([
    [{ providerId: 'a', clientId: 'x' }, 'discoveryUrl'],
    [
      {
        providerId: 'b',
        clientId: 'x',
        authorizationUrl: 'https://a',
        tokenUrl: 'https://t',
        jwksUrl: 'https://k',
      },
      'issuer',
    ],
  ])('refuses an incomplete config (%#)', (config, hint) => {
    // Arrange
    const options = { config: [config] }

    // Act
    const run = () => genericOAuth(options)

    // Assert
    expect(run).toThrow(hint)
  })
})
