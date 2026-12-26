import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearJwksCache } from '../../src/oauth/id-token'
import { github, google } from '../../src/social-providers'
import { MockProvider } from '../fixtures/mock-provider'
import { callback, oauthAuth, signInWith, startSignIn } from '../fixtures/oauth-auth'
import { PROVIDER_CASES } from '../fixtures/provider-cases'

afterEach(() => {
  clearJwksCache()
  vi.useRealTimers()
})

const routesOf = (id: string) => {
  const found = PROVIDER_CASES.find((item) => item.id === id)
  if (!found) throw new Error(`no case ${id}`)
  return found.routes
}
const ada = { sub: '1', email: 'ada@example.com', emailVerified: true, name: 'Ada' }

function setup(id: 'google' | 'github' = 'google') {
  const mock = new MockProvider(routesOf(id))
  const make = id === 'google' ? google : github
  const provider = make({ clientId: mock.clientId, clientSecret: mock.clientSecret })
  return { mock, ...oauthAuth([provider], mock) }
}

const errorOf = (response: Response) =>
  new URL(response.headers.get('location') ?? '', 'http://x').searchParams.get('error')

describe('OAuth state', () => {
  it('rejects a forged state', async () => {
    // Arrange
    const { auth, mock } = setup()
    const start = await startSignIn(auth, { provider: 'google', callbackURL: '/home' })
    const back = await mock.approve(start.data.url, ada)
    back.searchParams.set('state', 'forged-state-value-0000000000')

    // Act
    const response = await callback(auth, back, start.stateCookie)

    // Assert
    expect(response.status).toBe(302)
    expect(errorOf(response)).toBe('state_mismatch')
  })

  it('rejects a callback from a browser without the state cookie', async () => {
    // Arrange
    const { auth, mock } = setup()
    const start = await startSignIn(auth, { provider: 'google' })
    const back = await mock.approve(start.data.url, ada)

    // Act
    const response = await callback(auth, back, '')

    // Assert
    expect(errorOf(response)).toBe('state_mismatch')
    expect(response.headers.get('location')).toContain('/api/auth/error')
  })

  it('rejects a state that is used twice', async () => {
    // Arrange
    const { auth, mock } = setup()
    const first = await signInWith(auth, mock, ada, { provider: 'google' })

    // Act
    const replay = await callback(auth, first.back, first.start.stateCookie)

    // Assert
    expect(errorOf(replay)).toBe('state_mismatch')
  })

  it('rejects a reused code with a fresh state', async () => {
    // Arrange
    const { auth, mock } = setup('github')
    const first = await signInWith(auth, mock, ada, { provider: 'github' })
    const second = await startSignIn(auth, { provider: 'github' })
    const replay = new URL(first.back)
    replay.searchParams.set('state', new URL(second.data.url).searchParams.get('state') ?? '')

    // Act
    const response = await callback(auth, replay, second.stateCookie)

    // Assert
    expect(errorOf(response)).toBe('token_exchange_failed')
  })

  it('rejects a state made for another provider', async () => {
    // Arrange
    const { auth, mock } = setup()
    const start = await startSignIn(auth, { provider: 'google' })
    const back = await mock.approve(start.data.url, ada)
    const other = new URL(back.toString().replace('/callback/google', '/callback/github'))

    // Act
    const response = await callback(auth, other, start.stateCookie)

    // Assert
    expect(errorOf(response)).toBe('provider_not_found')
  })

  it('rejects an expired state', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, mock } = setup('github')
    const start = await startSignIn(auth, { provider: 'github' })
    const back = await mock.approve(start.data.url, ada)
    vi.setSystemTime(Date.now() + 11 * 60_000)

    // Act
    const response = await callback(auth, back, start.stateCookie)

    // Assert
    expect(errorOf(response)).toBe('state_mismatch')
  })
})

describe('callback URLs', () => {
  it('refuses an untrusted callbackURL before leaving for the provider', async () => {
    // Arrange
    const { auth } = setup()

    // Act
    const { response, data } = await startSignIn(auth, {
      provider: 'google',
      callbackURL: 'https://evil.example/steal',
    })

    // Assert
    expect(response.status).toBe(400)
    expect(data.code).toBe('INVALID_CALLBACK_URL')
  })

  it('allows a callbackURL on a trusted origin', async () => {
    // Arrange
    const { auth, mock } = setup()

    // Act
    const { location } = await signInWith(auth, mock, ada, {
      provider: 'google',
      callbackURL: 'https://app.example/welcome',
    })

    // Assert
    expect(location).toBe('https://app.example/welcome')
  })

  it('sends a new user to newUserCallbackURL and errors to errorCallbackURL', async () => {
    // Arrange
    const { auth, mock } = setup()
    const body = { provider: 'google', newUserCallbackURL: '/new', errorCallbackURL: '/oops' }

    // Act
    const created = await signInWith(auth, mock, ada, body)
    const start = await startSignIn(auth, body)
    const back = await mock.approve(start.data.url, ada)
    back.searchParams.delete('code')
    back.searchParams.set('error', 'access_denied')
    const denied = await callback(auth, back, start.stateCookie)

    // Assert
    expect(created.location).toBe('/new')
    expect(denied.headers.get('location')).toBe('/oops?error=access_denied')
  })

  it('reports a provider error and a missing code', async () => {
    // Arrange
    const { auth, mock } = setup()
    const start = await startSignIn(auth, { provider: 'google', callbackURL: '/a' })
    const back = await mock.approve(start.data.url, ada)
    back.searchParams.delete('code')
    const second = await startSignIn(auth, { provider: 'google', callbackURL: '/a' })
    const back2 = await mock.approve(second.data.url, ada)
    back2.searchParams.delete('code')
    back2.searchParams.set('error', 'server_error')

    // Act
    const noCode = await callback(auth, back, start.stateCookie)
    const failed = await callback(auth, back2, second.stateCookie)

    // Assert
    expect(errorOf(noCode)).toBe('no_code')
    expect(errorOf(failed)).toBe('provider_error')
  })

  it('refuses an unknown provider at sign-in', async () => {
    // Arrange
    const { auth } = setup()

    // Act
    const { response, data } = await startSignIn(auth, { provider: 'myspace' })

    // Assert
    expect(response.status).toBe(404)
    expect(data.code).toBe('PROVIDER_NOT_FOUND')
  })
})

describe('issuer in the callback (RFC 9207)', () => {
  function slackAuth() {
    const found = PROVIDER_CASES.find((item) => item.id === 'slack')
    if (!found) throw new Error('no slack case')
    const mock = new MockProvider(found.routes)
    return { mock, ...oauthAuth([found.make(mock.clientId, mock.clientSecret)], mock) }
  }

  it('refuses a callback that names another issuer, and accepts the right one', async () => {
    // Arrange
    const { auth, mock } = slackAuth()
    const wrong = await startSignIn(auth, { provider: 'slack' })
    const wrongBack = await mock.approve(wrong.data.url, ada)
    wrongBack.searchParams.set('iss', 'https://evil.example')
    const right = await startSignIn(auth, { provider: 'slack' })
    const rightBack = await mock.approve(right.data.url, ada)
    rightBack.searchParams.set('iss', 'https://slack.com')

    // Act
    const refused = await callback(auth, wrongBack, wrong.stateCookie)
    const accepted = await callback(auth, rightBack, right.stateCookie)

    // Assert
    expect(errorOf(refused)).toBe('provider_error')
    expect(errorOf(accepted)).toBeNull()
    expect(accepted.headers.getSetCookie().join(';')).toContain('session_token')
  })
})
