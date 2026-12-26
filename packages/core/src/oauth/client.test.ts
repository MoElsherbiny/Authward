import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clientCredentials,
  forgetEndpoints,
  parseTokens,
  providerEndpoints,
  scopesFor,
} from './client'
import type { OAuthProvider, ProviderEndpoints } from './types'

const NOW = new Date('2026-01-01T00:00:00Z')
const HOUR = 60 * 60 * 1000
const fetcher = async () => new Response()
const endpointsAt = (host: string): ProviderEndpoints => ({
  authorization: `https://${host}/a`,
  token: `https://${host}/t`,
})
const provider = (over: Partial<OAuthProvider> = {}): OAuthProvider => ({
  id: 'acme',
  name: 'Acme',
  clientId: 'client:id',
  clientSecret: 's/cret',
  defaultScopes: ['openid', 'email'],
  endpoints: endpointsAt('one.example'),
  getProfile: async () => {
    throw new Error('not called')
  },
  ...over,
})

afterEach(() => vi.useRealTimers())

describe('providerEndpoints', () => {
  it('looks the endpoints up once an hour, or after they were forgotten', async () => {
    // Arrange
    vi.useFakeTimers({ now: NOW })
    const find = vi.fn(async () => endpointsAt('one.example'))
    const acme = provider({ endpoints: find })

    // Act
    await providerEndpoints(acme, fetcher)
    await providerEndpoints(acme, fetcher)
    const cached = find.mock.calls.length
    vi.advanceTimersByTime(HOUR)
    await providerEndpoints(acme, fetcher)
    forgetEndpoints(acme)
    await providerEndpoints(acme, fetcher)

    // Assert
    expect(cached).toBe(1)
    expect(find).toHaveBeenCalledTimes(3)
  })

  it('serves the last good endpoints while discovery is down, and retries a minute later', async () => {
    // Arrange
    vi.useFakeTimers({ now: NOW })
    const find = vi.fn(async () => endpointsAt('two.example'))
    find.mockResolvedValueOnce(endpointsAt('one.example'))
    find.mockRejectedValueOnce(new Error('down'))
    const acme = provider({ endpoints: find })
    await providerEndpoints(acme, fetcher)
    vi.advanceTimersByTime(HOUR)

    // Act
    const during = await providerEndpoints(acme, fetcher)
    const soon = await providerEndpoints(acme, fetcher)
    const callsSoon = find.mock.calls.length
    vi.advanceTimersByTime(60_000)
    const later = await providerEndpoints(acme, fetcher)

    // Assert
    expect([during, soon]).toEqual([endpointsAt('one.example'), endpointsAt('one.example')])
    expect(callsSoon).toBe(2)
    expect(later).toEqual(endpointsAt('two.example'))
  })

  it('does not remember a first lookup that failed', async () => {
    // Arrange
    const find = vi.fn(async () => endpointsAt('one.example'))
    find.mockRejectedValueOnce(new Error('down'))
    const acme = provider({ endpoints: find })

    // Act
    const failed = await providerEndpoints(acme, fetcher).catch((error: unknown) => error)
    const found = await providerEndpoints(acme, fetcher)

    // Assert
    expect(failed).toMatchObject({ message: 'down' })
    expect(found).toEqual(endpointsAt('one.example'))
  })
})

describe('scopesFor', () => {
  it('joins the scopes without repeats, and can leave the defaults out', () => {
    // Act
    const all = scopesFor(provider({ scopes: ['email', 'files'] }), ['files', 'calendar'])
    const own = scopesFor(provider({ disableDefaultScopes: true, scopes: ['files'] }))

    // Assert
    expect(all).toEqual(['openid', 'email', 'files', 'calendar'])
    expect(own).toEqual(['files'])
  })
})

describe('parseTokens', () => {
  it('refuses a 200 answer that carries an error instead of a token', () => {
    // Arrange
    const body = { error: 'bad_verification_code', error_description: 'The code\nexpired.' }
    let thrown: unknown

    // Act
    try {
      parseTokens(body, NOW)
    } catch (error) {
      thrown = error
    }

    // Assert
    expect(thrown).toMatchObject({
      code: 'TOKEN_EXCHANGE_FAILED',
      cause: { status: 200, error: 'bad_verification_code', description: 'The code expired.' },
    })
  })

  it('ignores values of the wrong type and splits scopes on commas or spaces', () => {
    // Arrange
    const body = { access_token: 'at', refresh_token: 5, expires_in: '3600', scope: 'a,b c' }

    // Act
    const tokens = parseTokens(body, NOW)

    // Assert
    expect(tokens).toMatchObject({ accessToken: 'at', scopes: ['a', 'b', 'c'] })
    expect(tokens.refreshToken).toBeUndefined()
    expect(tokens.accessTokenExpiresAt).toBeUndefined()
  })
})

describe('clientCredentials', () => {
  const basic = { authorization: `Basic ${btoa('client%3Aid:s%2Fcret')}` }
  const inBody = { client_id: 'client:id', client_secret: 's/cret' }

  it.each<[string, Partial<OAuthProvider>, string[] | undefined, object]>([
    ['the body by default', {}, undefined, { headers: {}, params: inBody }],
    [
      'the body when both are listed',
      {},
      ['client_secret_basic', 'client_secret_post'],
      { headers: {}, params: inBody },
    ],
    ['the body when neither is listed', {}, ['private_key_jwt'], { headers: {}, params: inBody }],
    [
      'a header when only that is listed',
      {},
      ['client_secret_basic'],
      { headers: basic, params: {} },
    ],
    [
      'a header when the provider asks',
      { tokenAuth: 'basic' },
      undefined,
      { headers: basic, params: {} },
    ],
    [
      'the body when the provider asks',
      { tokenAuth: 'post' },
      ['client_secret_basic'],
      { headers: {}, params: inBody },
    ],
  ])('sends the secret in %s', async (_label, over, methods, expected) => {
    // Act
    const credentials = await clientCredentials(provider(over), methods)

    // Assert
    expect(credentials).toEqual(expected)
  })

  it('sends a public client id alone, under the name the provider uses', async () => {
    // Arrange
    const { clientSecret: _none, ...open } = provider({ clientIdParam: 'client_key' })

    // Act
    const credentials = await clientCredentials(open, ['client_secret_basic'])

    // Assert
    expect(credentials).toEqual({ headers: {}, params: { client_key: 'client:id' } })
  })
})
