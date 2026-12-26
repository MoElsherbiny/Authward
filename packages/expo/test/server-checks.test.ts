import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPkcePair, webCrypto } from '../src/index'
import { expo } from '../src/server'
import { resolveExpo } from '../src/server/settings'
import { APP_LINK, BASE, browserFlow, expoAuth, location, post, SystemBrowser } from './harness'

afterEach(() => vi.useRealTimers())

async function authorize(query: Record<string, string>) {
  const { auth } = expoAuth()
  const pair = await createPkcePair(webCrypto())
  const params = new URLSearchParams({
    provider: 'github',
    callback: APP_LINK,
    challenge: pair.challenge,
    ...query,
  })
  return auth.handler(new Request(`${BASE}/api/auth/expo/authorize?${params}`))
}

const codeOf = async (response: Response) => ((await response.json()) as { code: string }).code

describe('expo authorize checks', () => {
  it.each([
    ['an unlisted scheme', 'otherapp://auth/callback'],
    ['plain http', 'http://app.example/callback'],
    ['an untrusted https origin', 'https://evil.example/callback'],
    ['javascript', 'javascript:alert(1)//'],
    ['a relative path', '/callback'],
    ['a protocol-relative link', '//evil.example/callback'],
    ['a backslash trick', 'myapp:\\\\evil'],
    ['a link with user info', 'myapp://user:pass@auth/callback'],
  ])('refuses %s as the app link', async (_name, callback) => {
    // Arrange, Act
    const response = await authorize({ callback })

    // Assert
    expect(response.status).toBe(400)
    expect(await codeOf(response)).toBe('EXPO_INVALID_CALLBACK')
    expect(response.headers.getSetCookie()).toHaveLength(0)
  })

  it('accepts a universal link on a trusted origin', async () => {
    // Arrange, Act
    const response = await authorize({ callback: 'https://app.example/auth/callback' })

    // Assert
    expect(response.status).toBe(302)
  })

  it.each(['short', 'a'.repeat(44), `${'a'.repeat(42)}=`])(
    'refuses the challenge %s',
    async (challenge) => {
      // Arrange, Act
      const response = await authorize({ challenge })

      // Assert
      expect(response.status).toBe(400)
      expect(await codeOf(response)).toBe('EXPO_INVALID_CHALLENGE')
    },
  )

  it('refuses a provider that is not configured', async () => {
    // Arrange, Act
    const response = await authorize({ provider: 'google' })

    // Assert
    expect(response.status).toBe(404)
  })
})

describe('expo exchange checks', () => {
  it('refuses an expired code', async () => {
    // Arrange
    const { auth, gh } = expoAuth({ schemes: ['myapp'], codeExpiresIn: 10 })
    const pair = await createPkcePair(webCrypto())
    const flow = await browserFlow(auth, gh, { challenge: pair.challenge })
    const code = new URL(flow.appLink).searchParams.get('code') ?? ''
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 11_000)

    // Act
    const response = await post(auth, '/expo/exchange', { code, verifier: pair.verifier })

    // Assert
    expect(response.status).toBe(400)
  })

  it('refuses a malformed verifier before looking at the code', async () => {
    // Arrange
    const { auth } = expoAuth()

    // Act
    const response = await post(auth, '/expo/exchange', { code: 'x', verifier: 'short' })

    // Assert
    expect(response.status).toBe(400)
  })

  it('limits how often a code can be tried', async () => {
    // Arrange
    const { auth } = expoAuth()
    const body = { code: 'guess', verifier: 'v'.repeat(43) }
    const headers = { 'x-real-ip': '203.0.113.9' }

    // Act
    const statuses: number[] = []
    for (let i = 0; i < 12; i++)
      statuses.push((await post(auth, '/expo/exchange', body, headers)).status)

    // Assert
    expect(statuses).toContain(429)
  })
})

describe('expo settings', () => {
  it.each(['https', 'javascript', 'data', 'file', 'intent', 'not a scheme', 'x'])(
    'refuses the scheme %s',
    (scheme) => {
      // Arrange, Act, Assert
      expect(() => resolveExpo({ schemes: [scheme] })).toThrow(/expo:/)
    },
  )

  it.each([5, 301, 1.5])('refuses codeExpiresIn %s', (codeExpiresIn) => {
    // Arrange, Act, Assert
    expect(() => resolveExpo({ codeExpiresIn })).toThrow(/codeExpiresIn/)
  })

  it('needs bearer sessions', async () => {
    // Arrange
    const { auth } = expoAuth({ schemes: ['myapp'] }, { session: {} })

    // Act
    const outcome = await auth.handler(new Request(`${BASE}/api/auth/get-session`)).then(
      (response) => `status ${response.status}`,
      (error: unknown) => String(error),
    )

    // Assert
    expect(outcome).toMatch(/bearer|status 500/)
    expect(expo().id).toBe('expo')
  })
})

describe('expo finish', () => {
  it('does not hand over a browser session that existed before the flow', async () => {
    // Arrange
    const { auth, gh } = expoAuth()
    const pair = await createPkcePair(webCrypto())
    const flow = await browserFlow(auth, gh, { challenge: pair.challenge })

    // Act
    const replay = await flow.browser.open(`${BASE}/api/auth/expo/finish`)

    // Assert
    expect(flow.appLink).toContain('code=')
    expect(location(replay)).toContain('expo_flow_expired')
  })
})

describe('expo two-factor page', () => {
  it('never sends the browser to a page outside the trusted origins', async () => {
    // Arrange
    const { auth } = expoAuth({ schemes: ['myapp'], twoFactorPage: 'https://evil.example/2fa' })
    const pair = await createPkcePair(webCrypto())
    const browser = new SystemBrowser(auth)
    const query = new URLSearchParams({
      provider: 'github',
      callback: APP_LINK,
      challenge: pair.challenge,
    })
    await browser.open(`${BASE}/api/auth/expo/authorize?${query}`)

    // Act
    const step = await browser.open(`${BASE}/api/auth/expo/finish?challenge=totp`)

    // Assert
    expect(step.status).toBeGreaterThanOrEqual(400)
    expect(location(step)).not.toContain('evil.example')
  })
})

describe('loopback links for desktop apps', () => {
  const start = async (options: Parameters<typeof expoAuth>[0], callback: string) => {
    const { auth } = expoAuth(options)
    const params = new URLSearchParams({ provider: 'github', callback, challenge: 'a'.repeat(43) })
    return auth.handler(new Request(`${BASE}/api/auth/expo/authorize?${params}`))
  }

  it.each(['http://127.0.0.1:53682/auth/callback/abc', 'http://[::1]:8123/cb'])(
    'accepts %s when loopback is on',
    async (callback) => {
      // Arrange
      const options = { loopback: true }

      // Act
      const response = await start(options, callback)

      // Assert
      expect(response.status).toBe(302)
      expect(location(response)).toContain('github.com')
    },
  )

  it.each([
    'http://localhost:53682/cb',
    'http://127.0.0.1/cb',
    'http://127.0.0.2:5000/cb',
    'http://127.0.0.1.evil.test:5000/cb',
    'http://user:pass@127.0.0.1:5000/cb',
    'http://0x7f.0.0.1:5000/cb',
    'http://2130706433:5000/cb',
    'https://127.0.0.1:5000/cb',
  ])('refuses %s even with loopback on', async (callback) => {
    // Arrange
    const options = { loopback: true }

    // Act
    const response = await start(options, callback)

    // Assert
    expect(response.status).toBe(400)
  })

  it('refuses loopback links unless the server turns them on', async () => {
    // Arrange
    const options = { schemes: ['myapp'] }

    // Act
    const response = await start(options, 'http://127.0.0.1:53682/cb')

    // Assert
    expect(response.status).toBe(400)
  })
})
