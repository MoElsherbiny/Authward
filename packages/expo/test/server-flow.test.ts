import { describe, expect, it } from 'vitest'
import { createPkcePair, webCrypto } from '../src/index'
import { APP_LINK, BASE, browserFlow, expoAuth, location, post, SystemBrowser } from './harness'

const codeOf = (link: string) => new URL(link).searchParams.get('code') ?? ''
const errorOf = (link: string) => new URL(link, BASE).searchParams.get('error')

describe('expo sign-in through the system browser', () => {
  it('hands the app a one-time code and trades it for a bearer session', async () => {
    // Arrange
    const { auth, gh } = expoAuth()
    const pair = await createPkcePair(webCrypto())

    // Act
    const flow = await browserFlow(auth, gh, { challenge: pair.challenge })
    const exchange = await post(auth, '/expo/exchange', {
      code: codeOf(flow.appLink),
      verifier: pair.verifier,
    })
    const token = exchange.headers.get('set-auth-token') ?? ''
    const session = await auth.handler(
      new Request(`${BASE}/api/auth/get-session`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    )

    // Assert
    expect(location(flow.start).startsWith('https://github.com/login/oauth/authorize?')).toBe(true)
    expect(location(flow.back)).toBe(`${BASE}/api/auth/expo/finish`)
    expect(flow.appLink.startsWith(`${APP_LINK}?code=`)).toBe(true)
    expect(flow.browser.has('session_token')).toBe(false)
    expect(flow.browser.has('expo_flow')).toBe(false)
    expect(exchange.status).toBe(200)
    expect(token).not.toBe('')
    expect(((await session.json()) as { user: { email: string } }).user.email).toBe(
      'ada@example.com',
    )
  })

  it('uses the code up on a wrong verifier, so the right one fails after', async () => {
    // Arrange
    const { auth, gh } = expoAuth()
    const pair = await createPkcePair(webCrypto())
    const other = await createPkcePair(webCrypto())
    const flow = await browserFlow(auth, gh, { challenge: pair.challenge })
    const code = codeOf(flow.appLink)

    // Act
    const wrong = await post(auth, '/expo/exchange', { code, verifier: other.verifier })
    const late = await post(auth, '/expo/exchange', { code, verifier: pair.verifier })

    // Assert
    expect(wrong.status).toBe(400)
    expect(((await wrong.json()) as { code: string }).code).toBe('EXPO_INVALID_CODE')
    expect(wrong.headers.get('set-auth-token')).toBeNull()
    expect(late.status).toBe(400)
  })

  it('accepts a code once', async () => {
    // Arrange
    const { auth, gh } = expoAuth()
    const pair = await createPkcePair(webCrypto())
    const flow = await browserFlow(auth, gh, { challenge: pair.challenge })
    const body = { code: codeOf(flow.appLink), verifier: pair.verifier }

    // Act
    const first = await post(auth, '/expo/exchange', body)
    const second = await post(auth, '/expo/exchange', body)

    // Assert
    expect(first.status).toBe(200)
    expect(second.status).toBe(400)
  })

  it('returns a provider denial to the app with a safe error code', async () => {
    // Arrange
    const { auth, gh } = expoAuth()
    const pair = await createPkcePair(webCrypto())

    // Act
    const flow = await browserFlow(auth, gh, { challenge: pair.challenge }, true)

    // Assert
    expect(flow.appLink.startsWith(APP_LINK)).toBe(true)
    expect(errorOf(flow.appLink)).toMatch(/^[a-z0-9_]+$/)
    expect(new URL(flow.appLink).searchParams.get('code')).toBeNull()
  })

  it('sends a finish without its flow cookie to the error page, not to an app', async () => {
    // Arrange
    const { auth } = expoAuth()

    // Act
    const response = await auth.handler(new Request(`${BASE}/api/auth/expo/finish`))

    // Assert
    expect(response.status).toBe(302)
    expect(location(response).startsWith(`${BASE}/api/auth/error`)).toBe(true)
    expect(errorOf(location(response))).toBe('expo_flow_expired')
  })

  it('answers a two-factor sign-in with two_factor_required when no page is set', async () => {
    // Arrange
    const { auth } = expoAuth()
    const pair = await createPkcePair(webCrypto())
    const browser = new SystemBrowser(auth)
    const query = new URLSearchParams({
      provider: 'github',
      callback: APP_LINK,
      challenge: pair.challenge,
    })
    await browser.open(`${BASE}/api/auth/expo/authorize?${query}`)

    // Act
    const response = await browser.open(`${BASE}/api/auth/expo/finish?challenge=totp`)

    // Assert
    expect(location(response)).toBe(`${APP_LINK}?error=two_factor_required`)
    expect(browser.has('expo_flow')).toBe(false)
  })

  it('sends a two-factor sign-in to the page that shows the second step, keeping the flow', async () => {
    // Arrange
    const { auth } = expoAuth({ schemes: ['myapp'], twoFactorPage: '/auth/two-factor' })
    const pair = await createPkcePair(webCrypto())
    const browser = new SystemBrowser(auth)
    const query = new URLSearchParams({
      provider: 'github',
      callback: APP_LINK,
      challenge: pair.challenge,
    })
    await browser.open(`${BASE}/api/auth/expo/authorize?${query}`)

    // Act
    const response = await browser.open(`${BASE}/api/auth/expo/finish?challenge=totp`)
    const target = new URL(location(response), BASE)

    // Assert
    expect(target.pathname).toBe('/auth/two-factor')
    expect(target.searchParams.get('challenge')).toBe('totp')
    expect(target.searchParams.get('next')).toBe(`${BASE}/api/auth/expo/finish`)
    expect(browser.has('expo_flow')).toBe(true)
  })
})
