import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthEvent } from '../../src/events/types'
import { providerEndpoints } from '../../src/oauth/client'
import { fetchJson } from '../../src/oauth/http'
import { clearJwksCache } from '../../src/oauth/id-token'
import type { OAuthProvider } from '../../src/oauth/types'
import { google } from '../../src/social-providers'
import { MockProvider } from '../fixtures/mock-provider'
import { callback, oauthAuth, signInWith, startSignIn } from '../fixtures/oauth-auth'
import { PROVIDER_CASES } from '../fixtures/provider-cases'

afterEach(() => {
  clearJwksCache()
  vi.useRealTimers()
})

const ada = { sub: '7', email: 'ada@example.com', emailVerified: true, name: 'Ada' }
const by = { provider: 'google', callbackURL: '/in', errorCallbackURL: '/oops' }

function setup(over: Partial<OAuthProvider> = {}) {
  const routes = PROVIDER_CASES.find((item) => item.id === 'google')?.routes
  if (!routes) throw new Error('no google case')
  const mock = new MockProvider(routes)
  const log = vi.fn()
  const events: AuthEvent[] = []
  const provider = {
    ...google({ clientId: mock.clientId, clientSecret: mock.clientSecret }),
    ...over,
  }
  const { auth } = oauthAuth([provider], mock, {
    logger: { log },
    onEvent: (event) => void events.push(event),
  })
  return { auth, mock, log, events }
}

describe('sign-ins in two tabs', () => {
  it('both finish, in any order', async () => {
    // Arrange
    const { auth, mock } = setup()
    const a = await startSignIn(auth, by)
    const b = await startSignIn(auth, by, a.stateCookie)
    const jar = `${a.stateCookie}; ${b.stateCookie}`

    // Act
    const first = await callback(auth, await mock.approve(a.data.url, ada), jar)
    const second = await callback(auth, await mock.approve(b.data.url, ada), jar)

    // Assert
    expect(first.headers.get('location')).toBe('/in')
    expect(second.headers.get('location')).toBe('/in')
  })

  it('are not cancelled by a callback with a made-up state', async () => {
    // Arrange
    const { auth, mock } = setup()
    const start = await startSignIn(auth, by)

    // Act
    const forged = await callback(
      auth,
      'http://app.test/api/auth/callback/google?code=x&state=made-up',
      start.stateCookie,
    )
    const real = await callback(auth, await mock.approve(start.data.url, ada), start.stateCookie)

    // Assert
    expect(forged.headers.getSetCookie()).toEqual([])
    expect(real.headers.get('location')).toBe('/in')
  })

  it('keep only the last few flows, and refuse URLs too long for a cookie', async () => {
    // Arrange
    const { auth } = setup()
    const flows = Array.from({ length: 6 }, (_, i) => `authward.oauth_state_0000000${i}=x`)

    // Act
    const { response } = await startSignIn(auth, by, flows.join('; '))
    const long = `/${'a'.repeat(1900)}`
    const refused = await startSignIn(auth, { ...by, callbackURL: long, errorCallbackURL: long })

    // Assert
    const dropped = response.headers.getSetCookie().filter((line) => line.includes('Max-Age=0'))
    expect(dropped).toHaveLength(2)
    expect(refused.response.status).toBe(400)
  })
})

describe('a failed sign-in at a provider', () => {
  it('is logged with the reason the provider gave, and emitted', async () => {
    // Arrange
    const { auth, mock, log, events } = setup({ clientSecret: 'mistyped' })

    // Act
    const { location } = await signInWith(auth, mock, ada, by)

    // Assert
    expect(location).toBe('/oops?error=token_exchange_failed')
    const lines = JSON.stringify(log.mock.calls)
    expect(lines).toContain('Provider sign-in failed')
    expect(lines).toContain('invalid_client')
    expect(lines).not.toContain('code-1')
    expect(events.find((event) => event.type === 'sign-in.failed')).toMatchObject({
      detail: { method: 'google', reason: 'TOKEN_EXCHANGE_FAILED' },
    })
  })
})

describe('answers from providers', () => {
  it('are refused past 1 MB, even when they never end', async () => {
    // Arrange
    let sent = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 65_536
        controller.enqueue(new Uint8Array(65_536).fill(32))
      },
    })

    // Act
    const failed = await fetchJson(
      async () => new Response(endless),
      'https://id.example.com',
      {},
      'PROVIDER_ERROR',
    ).catch((error: unknown) => error)

    // Assert
    expect(failed).toMatchObject({ code: 'PROVIDER_ERROR' })
    expect(sent).toBeLessThan(3 * 1024 * 1024)
  })

  it('fill in an email the ID token leaves out, only for the same user', async () => {
    // Arrange
    const userInfo = 'https://openidconnect.googleapis.com/v1/userinfo'
    const attempt = async (sub: string) => {
      clearJwksCache()
      const { auth, mock } = setup()
      const json = { [userInfo]: () => ({ sub, email: ada.email, email_verified: true }) }
      Object.assign(mock.routes, { json })
      return (await signInWith(auth, mock, { sub: ada.sub, name: 'Ada' }, by)).location
    }

    // Act and assert
    expect(await attempt(ada.sub)).toBe('/in')
    expect(await attempt('someone-else')).toBe('/oops?error=email_not_found')
  })
})

describe('discovery and signing keys', () => {
  const endpoints = { authorization: 'https://i.test/a', token: 'https://i.test/t' }

  it('are read again after an hour, and the old ones serve through an outage', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const find = vi.fn(async () => endpoints)
    const provider = { ...google({ clientId: 'c' }), endpoints: find }
    const read = () => providerEndpoints(provider, fetch)
    await read()
    await read()
    const calls = find.mock.calls.length

    // Act
    vi.setSystemTime(Date.now() + 3_600_001)
    find.mockRejectedValueOnce(new Error('down'))
    const during = await read()

    // Assert
    expect(calls).toBe(1)
    expect(find).toHaveBeenCalledTimes(2)
    expect(during).toBe(endpoints)
  })

  it('sign users in with known keys while the key endpoint is down', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, mock } = setup()
    await signInWith(auth, mock, ada, by)
    vi.setSystemTime(Date.now() + 2 * 3_600_000)
    const jwks = mock.routes.jwks
    Object.assign(mock.routes, { jwks: 'https://moved.example/keys' })
    const issue = async () => {
      // The mock issues ID tokens only while it lists keys.
      const start = await startSignIn(auth, by)
      return callback(auth, await mock.approve(start.data.url, ada), start.stateCookie)
    }

    // Act
    const soon = await issue()
    vi.setSystemTime(Date.now() + 25 * 3_600_000)
    const late = await issue()

    // Assert
    expect(jwks).toBeDefined()
    expect(soon.headers.get('location')).toBe('/in')
    expect(late.headers.get('location')).toBe('/oops?error=invalid_id_token')
  })
})
