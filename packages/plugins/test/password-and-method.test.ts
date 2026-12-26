import type { AuthContext } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { admin } from '../src/admin/plugin'
import { emailOtp } from '../src/email-otp/plugin'
import { haveIBeenPwned } from '../src/have-i-been-pwned/plugin'
import { lastLoginMethod } from '../src/last-login-method/plugin'
import { Browser, PASSWORD, pluginAuth, proveSession, signedUp, signIn } from './fixtures/harness'

/** A Have I Been Pwned range API that knows one leaked password. */
async function rangeApi(leaked: string): Promise<typeof fetch> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(leaked))
  const hash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
  return (async (url: string | URL | Request) =>
    String(url).endsWith(hash.slice(0, 5))
      ? new Response(`${hash.slice(5)}:42\r\n0000000000000000000000000000000000A:0`)
      : new Response('')) as typeof fetch
}

const down = (async () => new Response('', { status: 503 })) as typeof fetch

describe('haveIBeenPwned', () => {
  it('refuses a leaked password at sign-up and allows a safe one', async () => {
    // Arrange
    const { auth } = pluginAuth([haveIBeenPwned({ fetch: await rangeApi('password123456') })])
    const signUp = (password: string) =>
      new Browser(auth).json<{ code?: string }>('/sign-up/email', {
        body: { name: 'Ada', email: `${password.length}@example.com`, password },
      })

    // Act
    const leaked = await signUp('password123456')
    const safe = await signUp(PASSWORD)

    // Assert
    expect(leaked.data.code).toBe('PASSWORD_LEAKED')
    expect(safe.status).toBe(200)
  })

  it('checks plugin routes too, such as a reset with an email code', async () => {
    // Arrange
    const codes: string[] = []
    const { auth } = pluginAuth([
      haveIBeenPwned({ fetch: await rangeApi('password123456') }),
      emailOtp({ sendVerificationOTP: ({ otp }) => void codes.push(otp) }),
    ])
    await signedUp(auth)
    const browser = new Browser(auth)
    await browser.call('/email-otp/send-verification-otp', {
      body: { email: 'ada@example.com', type: 'forget-password' },
    })

    // Act
    const reset = await browser.json<{ code: string }>('/email-otp/reset-password', {
      body: { email: 'ada@example.com', otp: codes[0], password: 'password123456' },
    })

    // Assert
    expect(reset.data.code).toBe('PASSWORD_LEAKED')
  })

  it('checks passwords an admin sets for someone else', async () => {
    // Arrange
    const leaked = 'password123456'
    const { auth } = pluginAuth([haveIBeenPwned({ fetch: await rangeApi(leaked) }), admin()])
    const boss = await signedUp(auth)
    const { store } = await auth.$context
    await store.updateMany('user', [], { role: 'admin' })
    await proveSession(auth, boss)
    const { data } = await boss.json<{ user: { id: string } }>('/get-session')

    // Act
    const created = await boss.json<{ code: string }>('/admin/create-user', {
      body: { name: 'Bo', email: 'bo@example.com', password: leaked },
    })
    const set = await boss.json<{ code: string }>('/admin/set-user-password', {
      body: { userId: data.user.id, newPassword: leaked },
    })

    // Assert
    expect([created.data.code, set.data.code]).toEqual(['PASSWORD_LEAKED', 'PASSWORD_LEAKED'])
  })

  it('allows the password when the check can not run, unless told to fail closed', async () => {
    // Arrange
    const open = pluginAuth([haveIBeenPwned({ fetch: down })]).auth
    const closed = pluginAuth([haveIBeenPwned({ fetch: down, failClosed: true })]).auth
    const body = { name: 'Ada', email: 'ada@example.com', password: PASSWORD }

    // Act
    const allowed = await new Browser(open).json('/sign-up/email', { body })
    const refused = await new Browser(closed).json<{ code: string }>('/sign-up/email', { body })

    // Assert
    expect(allowed.status).toBe(200)
    expect(refused.data.code).toBe('PASSWORD_LEAKED')
  })

  it('checks extra paths and ignores bodies without the field', async () => {
    // Arrange
    const { auth } = pluginAuth([
      haveIBeenPwned({ fetch: await rangeApi('x'), paths: { '/sign-in/email': 'missing' } }),
    ])
    await signedUp(auth)

    // Act
    const result = await signIn(new Browser(auth))

    // Assert
    expect(result.status).toBe(200)
  })
})

describe('lastLoginMethod', () => {
  it('sets a readable cookie with the method after sign-in', async () => {
    // Arrange
    const { auth } = pluginAuth([lastLoginMethod()])
    await signedUp(auth)
    const browser = new Browser(auth)

    // Act
    const response = await browser.call('/sign-in/email', {
      body: { email: 'ada@example.com', password: PASSWORD },
    })
    const cookie = response.headers
      .getSetCookie()
      .find((header) => header.includes('last_login_method'))

    // Assert
    expect(cookie).toContain('=email-password')
    expect(cookie?.toLowerCase()).not.toContain('httponly')
  })

  it('keeps the method on the user when asked', async () => {
    // Arrange
    const { auth } = pluginAuth([lastLoginMethod({ storeInDatabase: true, maxAgeDays: 7 })])
    await signedUp(auth)

    // Act
    await signIn(new Browser(auth))
    const { store } = await (auth as { $context: Promise<AuthContext> }).$context
    const user = await store.findOne<{ lastLoginMethod: string }>('user', [
      { field: 'email', value: 'ada@example.com' },
    ])

    // Assert
    expect(user?.lastLoginMethod).toBe('email-password')
  })
})
