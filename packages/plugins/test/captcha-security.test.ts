import { createAuth, createScryptHasher } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { describe, expect, it, vi } from 'vitest'
import { captcha } from '../src/captcha/plugin'
import { passes } from '../src/captcha/verify'
import { emailOtp } from '../src/email-otp/plugin'
import { phoneNumber } from '../src/phone-number/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { BASE, Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'
import { enableTotp } from './fixtures/two-factor'

const IP = { 'x-real-ip': '203.0.113.9' }

const okFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
  const body = new URLSearchParams(String(init?.body))
  return Response.json({ success: body.get('response') === 'good' })
}) as typeof fetch

describe('captcha security hardening', () => {
  it.each([
    ['/email-otp/verify-email', { email: 'ada@example.com', otp: '000000' }],
    ['/email-otp/reset-password', { email: 'ada@example.com', otp: '000000', password: PASSWORD }],
    [
      '/phone-number/reset-password',
      { phoneNumber: '+14155550123', otp: '000000', newPassword: PASSWORD },
    ],
  ])('protects %s after failed sign-in attempts', async (path, body) => {
    // Arrange
    const { auth } = pluginAuth(
      [
        captcha({
          provider: 'cloudflare-turnstile',
          secretKey: 'secret',
          fetch: okFetch,
          endpoints: [],
          failedSignInsBeforeCaptcha: 2,
        }),
        emailOtp({ sendVerificationOTP: () => undefined }),
        phoneNumber({ sendOTP: () => undefined }),
      ],
      { rateLimit: { enabled: false } },
    )
    await signedUp(auth)
    const browser = new Browser(auth, IP)
    await signIn(browser, 'wrong-one')
    await signIn(browser, 'wrong-two')

    // Act
    const blocked = await browser.json<{ code?: string }>(path, { body })

    // Assert
    expect(blocked.data.code).toBe('CAPTCHA_REQUIRED')
  })

  it('protects /two-factor/verify after failed attempts', async () => {
    // Arrange
    const { auth } = pluginAuth(
      [
        captcha({
          provider: 'cloudflare-turnstile',
          secretKey: 'secret',
          fetch: okFetch,
          endpoints: [],
          failedSignInsBeforeCaptcha: 2,
        }),
        twoFactor(),
      ],
      { rateLimit: { enabled: false } },
    )
    await enableTotp(await signedUp(auth))
    const browser = new Browser(auth, IP)
    await signIn(browser)
    await browser.call('/two-factor/verify', { body: { code: '000000' } })
    await browser.call('/two-factor/verify', { body: { code: '000000' } })

    // Act
    const blocked = await browser.json<{ code?: string }>('/two-factor/verify', {
      body: { code: '000000' },
    })

    // Assert
    expect(blocked.data.code).toBe('CAPTCHA_REQUIRED')
  })

  it('fails closed when minScore is configured and reCAPTCHA omits score', () => {
    // Act and Assert
    expect(
      passes({ provider: 'google-recaptcha', secretKey: 's', minScore: 0.7 }, { success: true }),
    ).toBe(false)
    expect(passes({ provider: 'google-recaptcha', secretKey: 's' }, { success: true })).toBe(true)
    expect(
      passes(
        { provider: 'google-recaptcha', secretKey: 's', minScore: 0.7 },
        { success: true, score: 0.8 },
      ),
    ).toBe(true)
  })

  it('warns via logger and fails closed when ipAddressHeaders is unconfigured and IP is unknown', async () => {
    // Arrange
    const warnings: string[] = []
    const auth = createAuth({
      secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
      database: memoryAdapter(),
      baseURL: BASE,
      logger: {
        level: 'warn',
        log: (level, message) => {
          if (level === 'warn') warnings.push(message)
        },
      },
      rateLimit: { enabled: false },
      emailAndPassword: {
        enabled: true,
        password: createScryptHasher({ logN: 10 }),
        requireEmailVerification: false,
      },
      plugins: [
        captcha({
          provider: 'cloudflare-turnstile',
          secretKey: 'secret',
          fetch: okFetch,
          endpoints: [],
        }),
      ],
    })
    await signedUp(auth)
    const spy = vi.spyOn(console, 'warn')

    // Act
    const withoutToken = await signIn(new Browser(auth))
    const withToken = await signIn(new Browser(auth, { 'x-captcha-response': 'good' }))

    // Assert
    expect(warnings.some((msg) => /ipAddressHeaders|client IP/i.test(msg))).toBe(true)
    expect(spy).not.toHaveBeenCalled()
    expect((withoutToken.data as { code?: string }).code).toBe('CAPTCHA_REQUIRED')
    expect(withToken.status).toBe(200)
    spy.mockRestore()
  })
})
