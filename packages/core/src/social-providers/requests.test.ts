import { describe, expect, it } from 'vitest'
import { authorizationURL, exchangeCode } from '../oauth/client'
import type { OAuthProvider } from '../oauth/types'
import * as all from './index'

const secrets = { clientId: 'my-id', clientSecret: 'my-secret' }
const NOW = new Date('2026-12-01T00:00:00Z')

interface Sent {
  readonly url: string
  readonly method: string | undefined
  readonly headers: Headers
  readonly body: string
}

/** Records every request and answers like a token endpoint. */
function recorder(answer: Record<string, unknown> = { access_token: 'fresh' }, status = 200) {
  const sent: Sent[] = []
  const fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    sent.push({ url: String(input), method: init.method, headers, body: String(init.body ?? '') })
    return new Response(JSON.stringify(answer), { status })
  }
  return { sent, fetch }
}

async function exchange(provider: OAuthProvider) {
  const { sent, fetch } = recorder()
  await exchangeCode(provider, fetch, {
    code: 'c',
    codeVerifier: 'v',
    redirectURI: 'https://app.example/cb',
    now: NOW,
  })
  const [request] = sent
  if (!request) throw new Error('nothing was sent')
  return request
}

const authorize = async (provider: OAuthProvider) =>
  new URL(
    await authorizationURL(
      provider,
      {
        state: 's',
        codeChallenge: provider.pkce === false ? undefined : 'challenge',
        redirectURI: 'https://app.example/cb',
        scopes: ['a', 'b'],
        nonce: undefined,
        loginHint: undefined,
      },
      recorder().fetch,
    ),
  ).searchParams

const revoke = async (provider: OAuthProvider, token: string, hint: string, status = 200) => {
  const { sent, fetch } = recorder({ access_token: 'fresh' }, status)
  await provider.revokeToken?.({ token, hint, fetch })
  return sent
}

describe('token requests', () => {
  it('sends JSON with the client in the body to Atlassian', async () => {
    // Act
    const request = await exchange(all.atlassian(secrets))

    // Assert
    expect(request.headers.get('content-type')).toBe('application/json')
    expect(JSON.parse(request.body)).toMatchObject({
      grant_type: 'authorization_code',
      client_id: 'my-id',
      client_secret: 'my-secret',
      code: 'c',
    })
  })

  it('sends JSON, Basic auth and the API version to Notion', async () => {
    // Act
    const request = await exchange(all.notion(secrets))

    // Assert
    expect(request.headers.get('authorization')).toBe(`Basic ${btoa('my-id:my-secret')}`)
    expect(request.headers.get('notion-version')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(JSON.parse(request.body)).not.toHaveProperty('client_secret')
  })

  it('names the client id client_key and sends no PKCE at TikTok', async () => {
    // Arrange
    const provider = all.tiktok(secrets)

    // Act
    const params = await authorize(provider)
    const body = new URLSearchParams((await exchange(provider)).body)

    // Assert
    expect(params.get('client_key')).toBe('my-id')
    expect(params.has('client_id')).toBe(false)
    expect(params.get('scope')).toBe('a,b')
    expect(params.has('code_challenge')).toBe(false)
    expect(body.get('client_key')).toBe('my-id')
    expect(body.has('client_id')).toBe(false)
    expect(body.has('code_verifier')).toBe(false)
  })
})

describe('PKCE defaults', () => {
  const ghes = { ...secrets, baseURL: 'https://github.example.com' }

  it.each([
    ['slack', all.slack(secrets), false],
    ['tiktok', all.tiktok(secrets), false],
    ['github server', all.github(ghes), false],
    ['github', all.github(secrets), undefined],
    ['linkedin', all.linkedin(secrets), undefined],
  ])('%s', (_name, provider, expected) => {
    // Assert
    expect(provider.pkce).toBe(expected)
  })

  it.each([
    ['slack', all.slack({ ...secrets, pkce: true }), true],
    ['tiktok', all.tiktok({ ...secrets, pkce: true }), true],
    ['github server', all.github({ ...ghes, pkce: true }), true],
    ['google', all.google({ ...secrets, pkce: false }), false],
  ])("the app's own choice wins for %s", (_name, provider, expected) => {
    // Assert
    expect(provider.pkce).toBe(expected)
  })
})

describe('addresses the app can change', () => {
  it('points GitHub at an Enterprise Server', async () => {
    // Act
    const { endpoints } = all.github({ ...secrets, baseURL: 'https://git.example.com/' })

    // Assert
    expect(endpoints).toEqual({
      authorization: 'https://git.example.com/login/oauth/authorize',
      token: 'https://git.example.com/login/oauth/access_token',
      userInfo: 'https://git.example.com/api/v3/user',
    })
  })

  it.each([
    'http://a.example',
    'https://a.example/path',
    'https://user:pw@a.example',
    'https://a.example?x=1',
    'not a host',
    '',
  ])('refuses %j as a host', (value) => {
    // Act
    const run = () => all.httpsOrigin(value, 'domain')

    // Assert
    expect(run).toThrow('domain')
  })

  it('accepts only the chosen Microsoft cloud as the issuer', () => {
    // Arrange
    const tid = '9188040d-6c67-4c5b-b112-36a304b66dad'
    const { endpoints } = all.microsoft({
      ...secrets,
      authority: 'https://login.microsoftonline.us',
    })
    if (typeof endpoints === 'function' || typeof endpoints.issuer !== 'function')
      throw new Error('expected an issuer check')

    // Act
    const { issuer } = endpoints
    const results = ['us', 'com'].map((end) =>
      issuer(`https://login.microsoftonline.${end}/${tid}/v2.0`, { tid } as never),
    )

    // Assert
    expect(results).toEqual([true, false])
    expect(endpoints.token).toBe('https://login.microsoftonline.us/common/oauth2/v2.0/token')
  })

  it('refuses an unknown Microsoft authority and a bad user pool id', () => {
    // Act
    const cloud = () => all.microsoft({ ...secrets, authority: 'https://evil.example' as never })
    const pool = () => all.cognito({ ...secrets, domain: 'a.example', userPoolId: '../x' })

    // Assert
    expect(cloud).toThrow('authority')
    expect(pool).toThrow('userPoolId')
  })
})

describe('ending access', () => {
  it('deletes the whole grant at GitHub with Basic auth', async () => {
    // Act
    const [request] = await revoke(all.github(secrets), 'gho_1', 'access_token')

    // Assert
    expect(request).toMatchObject({
      url: 'https://api.github.com/applications/my-id/grant',
      method: 'DELETE',
      body: JSON.stringify({ access_token: 'gho_1' }),
    })
    expect(request?.headers.get('authorization')).toBe(`Basic ${btoa('my-id:my-secret')}`)
  })

  it('gets a fresh access token first when only a refresh token is held', async () => {
    // Act
    const sent = await revoke(all.twitch(secrets), 'rt', 'refresh_token')

    // Assert
    expect(sent.map((request) => request.url)).toEqual([
      'https://id.twitch.tv/oauth2/token',
      'https://id.twitch.tv/oauth2/revoke',
    ])
    expect(sent[1]?.body).toBe('client_id=my-id&token=fresh')
  })

  it.each([
    ['tiktok', all.tiktok(secrets), 'client_key=my-id&client_secret=my-secret&token=at'],
    ['line', all.line(secrets), 'access_token=at&client_id=my-id&client_secret=my-secret'],
    ['notion', all.notion(secrets), '{"token":"at"}'],
    ['kakao', all.kakao(secrets), ''],
    ['dropbox', all.dropbox(secrets), ''],
  ])('sends %s what it asks for', async (_name, provider, body) => {
    // Act
    const [request] = await revoke(provider, 'at', 'access_token')

    // Assert
    expect(request).toMatchObject({ method: 'POST', body })
  })

  it('reports a refusal', async () => {
    // Act
    const result = revoke(all.kakao(secrets), 'at', 'access_token', 401)

    // Assert
    await expect(result).rejects.toThrow('401')
  })
})
