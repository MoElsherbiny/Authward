import { describe, expect, it } from 'vitest'
import { captcha } from '../src/captcha/plugin'
import type { CaptchaOptions } from '../src/captcha/types'
import { emailOtp } from '../src/email-otp/plugin'
import { phoneNumber } from '../src/phone-number/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'
import { enableTotp } from './fixtures/two-factor'

const IP = { 'x-real-ip': '203.0.113.9' }

/** A captcha service that passes the token `good` and gives `score`. */
function service(score?: number) {
  const seen: URLSearchParams[] = []
  const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = new URLSearchParams(String(init?.body))
    seen.push(body)
    return Response.json({ success: body.get('response') === 'good', score })
  }) as typeof fetch
  return { seen, fetcher }
}

function setup(options: Partial<CaptchaOptions> = {}, score?: number) {
  const { seen, fetcher } = service(score)
  const { auth } = pluginAuth(
    [
      captcha({
        provider: 'cloudflare-turnstile',
        secretKey: 'secret',
        fetch: fetcher,
        ...options,
      }),
    ],
    { rateLimit: { enabled: false } },
  )
  return { auth, seen }
}

const signUp = (browser: Browser) =>
  browser.json<{ code?: string }>('/sign-up/email', {
    body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
  })

describe('captcha', () => {
  it('needs a token at sign-up and passes a good one to the service', async () => {
    // Arrange
    const { auth, seen } = setup()

    // Act
    const missing = await signUp(new Browser(auth, IP))
    const bad = await signUp(new Browser(auth, { ...IP, 'x-captcha-response': 'bad' }))
    const good = await signUp(new Browser(auth, { ...IP, 'x-captcha-response': 'good' }))

    // Assert
    expect(missing.data.code).toBe('CAPTCHA_REQUIRED')
    expect(bad.data.code).toBe('CAPTCHA_FAILED')
    expect(good.status).toBe(200)
    expect(seen.at(-1)?.get('secret')).toBe('secret')
    expect(seen.at(-1)?.get('remoteip')).toBe('203.0.113.9')
  })

  it('lets sign-in through until an IP fails a few times', async () => {
    // Arrange
    const { auth } = setup({ endpoints: [], failedSignInsBeforeCaptcha: 2 })
    await signedUp(auth)
    const browser = new Browser(auth, IP)

    // Act
    const first = await signIn(browser, 'wrong one')
    const second = await signIn(browser, 'wrong two')
    const third = await signIn(browser)
    const otherIp = await signIn(new Browser(auth, { 'x-real-ip': '198.51.100.1' }))
    const withToken = await signIn(new Browser(auth, { ...IP, 'x-captcha-response': 'good' }))

    // Assert
    expect([first.status, second.status]).toEqual([401, 401])
    expect((third.data as { code?: string }).code).toBe('CAPTCHA_REQUIRED')
    expect(otherIp.status).toBe(200)
    expect(withToken.status).toBe(200)
  })

  it('checks the reCAPTCHA v3 score', async () => {
    // Arrange
    const low = setup({ provider: 'google-recaptcha', minScore: 0.7 }, 0.3).auth
    const high = setup({ provider: 'google-recaptcha' }, 0.9).auth
    const headers = { ...IP, 'x-captcha-response': 'good' }

    // Act
    const refused = await signUp(new Browser(low, headers))
    const allowed = await signUp(new Browser(high, headers))

    // Assert
    expect(refused.data.code).toBe('CAPTCHA_FAILED')
    expect(allowed.status).toBe(200)
  })

  it('fails closed when the service can not be reached', async () => {
    // Arrange
    const down = (async () => Promise.reject(new Error('offline'))) as typeof fetch
    const error = (async () => new Response('', { status: 500 })) as typeof fetch
    const headers = { ...IP, 'x-captcha-response': 'good' }

    // Act
    const results = await Promise.all(
      [down, error].map((fetcher) =>
        signUp(new Browser(setup({ provider: 'hcaptcha', fetch: fetcher }).auth, headers)),
      ),
    )

    // Assert
    expect(results.map((result) => result.data.code)).toEqual(['CAPTCHA_FAILED', 'CAPTCHA_FAILED'])
  })
})

describe('captcha after wrong codes', () => {
  function withCodes() {
    const { fetcher } = service()
    const { auth } = pluginAuth(
      [
        captcha({
          provider: 'cloudflare-turnstile',
          secretKey: 'secret',
          fetch: fetcher,
          endpoints: [],
          failedSignInsBeforeCaptcha: 2,
        }),
        emailOtp({ sendVerificationOTP: () => undefined }),
        phoneNumber({ sendOTP: () => undefined }),
        twoFactor(),
      ],
      { rateLimit: { enabled: false } },
    )
    return auth
  }

  it.each([
    ['/sign-in/email-otp', { email: 'ada@example.com', otp: '000000' }],
    ['/phone-number/verify', { phoneNumber: '+14155550123', code: '000000' }],
  ])('asks for a token on %s after wrong codes there', async (path, body) => {
    // Arrange
    const browser = new Browser(withCodes(), IP)
    const guess = async () => (await browser.json<{ code: string }>(path, { body })).data.code

    // Act
    const answers = [await guess(), await guess(), await guess()]

    // Assert
    expect(answers).toEqual(['INVALID_OTP', 'INVALID_OTP', 'CAPTCHA_REQUIRED'])
  })

  it('counts wrong second-step codes, and every address of one IPv6 network', async () => {
    // Arrange
    const auth = withCodes()
    await enableTotp(await signedUp(auth))
    const from = (ip: string) => new Browser(auth, { 'x-real-ip': ip })
    for (const ip of ['2001:db8:1:2::1', '2001:db8:1:2::2']) {
      const browser = from(ip)
      await signIn(browser)
      await browser.call('/two-factor/verify', { body: { code: '000000' } })
    }

    // Act
    const neighbour = await signIn(from('2001:db8:1:2:ffff::9'))
    const elsewhere = await signIn(from('2001:db8:1:3::1'))

    // Assert
    expect((neighbour.data as { code?: string }).code).toBe('CAPTCHA_REQUIRED')
    expect(elsewhere.data.challenge).toBe('totp')
  })
})
