import { describe, expect, it } from 'vitest'
import type { AuthOptions } from './types'
import { resolveAccountSettings } from './validate-email-password'

const resolve = (options: Partial<AuthOptions>) => resolveAccountSettings(options as AuthOptions)

const errorOf = (options: Partial<AuthOptions>): string => {
  try {
    resolve(options)
    return ''
  } catch (error) {
    return (error as Error).message
  }
}

describe('resolveAccountSettings', () => {
  it('keeps everything off and fills safe defaults', () => {
    // Act
    const settings = resolve({})

    // Assert
    expect(settings.emailAndPassword).toMatchObject({
      enabled: false,
      minPasswordLength: 15,
      maxPasswordLength: 128,
      autoSignIn: true,
      resetPasswordTokenExpiresIn: 1800,
      revokeSessionsOnPasswordReset: true,
      passwordHistory: 0,
      leakCheck: undefined,
      minPasswordScore: 0,
      lockout: { maxFailures: 10, window: 900, duration: 900 },
    })
    expect(settings.emailVerification).toEqual({
      sendOnSignUp: false,
      sendOnSignIn: false,
      autoSignIn: false,
      expiresIn: 3600,
    })
    expect(settings.changeEmailEnabled).toBe(false)
    expect(settings.deleteUserEnabled).toBe(false)
  })

  it('sends a verification email on sign-up when verification is required', () => {
    // Act
    const settings = resolve({
      emailAndPassword: { enabled: true, requireEmailVerification: true },
      emailVerification: { sendVerificationEmail: () => undefined },
    })

    // Assert
    expect(settings.emailVerification.sendOnSignUp).toBe(true)
  })

  it('requires verification by default once a verification email can be sent', () => {
    // Act
    const sends = resolve({
      emailAndPassword: { enabled: true },
      emailVerification: { sendVerificationEmail: () => undefined },
    })
    const cannot = resolve({ emailAndPassword: { enabled: true } })
    const optedOut = resolve({
      emailAndPassword: { enabled: true, requireEmailVerification: false },
      emailVerification: { sendVerificationEmail: () => undefined },
    })

    // Assert
    expect(sends.emailAndPassword.requireEmailVerification).toBe(true)
    expect(cannot.emailAndPassword.requireEmailVerification).toBe(false)
    expect(optedOut.emailAndPassword.requireEmailVerification).toBe(false)
  })

  it('turns checkLeakedPasswords: true into default leak check settings', () => {
    // Act
    const settings = resolve({ emailAndPassword: { enabled: true, checkLeakedPasswords: true } })

    // Assert
    expect(settings.emailAndPassword.leakCheck).toEqual({})
  })

  it.each([
    [{ emailAndPassword: { enabled: true, minPasswordLength: 6 } }, 'minPasswordLength'],
    [{ emailAndPassword: { enabled: true, maxPasswordLength: 300 } }, 'maxPasswordLength'],
    [{ emailAndPassword: { enabled: true, passwordHistory: 30 } }, 'passwordHistory'],
    [{ emailAndPassword: { enabled: true, minPasswordScore: 5 } }, 'minPasswordScore'],
    [{ emailAndPassword: { enabled: true, resetPasswordTokenExpiresIn: 10 } }, 'resetPassword'],
    [{ emailVerification: { expiresIn: 1.5 } }, 'emailVerification.expiresIn'],
    [{ emailAndPassword: { enabled: true, lockout: { maxFailures: 2 } } }, 'lockout.maxFailures'],
    [{ emailAndPassword: { enabled: true, lockout: { duration: 5 } } }, 'lockout.duration'],
    [
      { emailAndPassword: { enabled: true, requireEmailVerification: true } },
      'sendVerificationEmail',
    ],
  ])('refuses unsafe settings: %o', (options, mentioned) => {
    // Act
    const message = errorOf(options as Partial<AuthOptions>)

    // Assert
    expect(message).toContain(mentioned)
  })

  it('turns lockout off with false', () => {
    // Act
    const settings = resolve({ emailAndPassword: { enabled: true, lockout: false } })

    // Assert
    expect(settings.emailAndPassword.lockout).toBeUndefined()
  })
})
