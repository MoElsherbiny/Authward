import { describe, expect, it } from 'vitest'
import { emailOtp } from '../src/email-otp/plugin'
import { haveIBeenPwned, PASSWORD_PATHS } from '../src/have-i-been-pwned/plugin'
import { Browser, pluginAuth } from './fixtures/harness'

async function rangeApi(leaked: string): Promise<typeof fetch> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(leaked))
  const hash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
  return (async (url: string | URL | Request) =>
    String(url).endsWith(hash.slice(0, 5))
      ? new Response(`${hash.slice(5)}:42`)
      : new Response('')) as typeof fetch
}

describe('haveIBeenPwned security hardening', () => {
  it('protects POST /set-password against leaked passwords', async () => {
    // Arrange
    const codes: string[] = []
    const leaked = 'password123456'
    const { auth } = pluginAuth([
      haveIBeenPwned({ fetch: await rangeApi(leaked) }),
      emailOtp({ sendVerificationOTP: ({ otp }) => void codes.push(otp) }),
    ])
    const browser = new Browser(auth)
    await browser.call('/email-otp/send-verification-otp', {
      body: { email: 'ada@example.com', type: 'sign-in' },
    })
    await browser.call('/sign-in/email-otp', {
      body: { email: 'ada@example.com', otp: codes[0] },
    })

    // Act
    const refused = await browser.json<{ code?: string }>('/set-password', {
      body: { newPassword: leaked },
    })

    // Assert
    expect(PASSWORD_PATHS['/set-password']).toBe('newPassword')
    expect(refused.data.code).toBe('PASSWORD_LEAKED')
  })
})
