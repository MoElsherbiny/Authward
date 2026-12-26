import { contextWordsFrom } from '../password/common'
import { createScryptHasher } from '../password/hasher'
import type { LeakCheckOptions } from '../password/leaked'
import type {
  LockoutOptions,
  ResolvedAccountSettings,
  ResolvedEmailAndPassword,
  ResolvedEmailLinks,
  ResolvedLockout,
} from './email-password-types'
import { fail } from './fail'
import type { AuthOptions } from './types'

const MINUTE = 60
const HOUR = 60 * MINUTE
const MAX_PASSWORD = 256

function seconds(option: string, value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value < MINUTE || value > 7 * 24 * HOUR)
    fail(option, 'use whole seconds from 60 to 604800 (7 days).')
  return value
}

function gracePeriod(value: number | undefined): number {
  if (value === undefined) return 0
  if (!Number.isInteger(value) || value < HOUR || value > 90 * 24 * HOUR)
    fail('user.deleteUser.gracePeriod', 'use whole seconds from 3600 to 7776000 (90 days).')
  return value
}

function wholeNumber(option: string, value: number | undefined, max: number): number {
  if (value === undefined) return 0
  if (!Number.isInteger(value) || value < 0 || value > max)
    fail(option, `use a whole number from 0 to ${max}.`)
  return value
}

function passwordLengths(options: AuthOptions): { min: number; max: number } {
  const min = options.emailAndPassword?.minPasswordLength ?? 15
  const max = options.emailAndPassword?.maxPasswordLength ?? 128
  if (!Number.isInteger(min) || min < 8)
    fail('emailAndPassword.minPasswordLength', 'use a whole number of 8 or more.')
  if (!Number.isInteger(max) || max < min || max > MAX_PASSWORD)
    fail(
      'emailAndPassword.maxPasswordLength',
      `use a whole number from minPasswordLength to ${MAX_PASSWORD}.`,
    )
  return { min, max }
}

function leakCheck(value: boolean | LeakCheckOptions | undefined): LeakCheckOptions | undefined {
  if (value === undefined || value === false) return undefined
  return value === true ? {} : value
}

function lockout(value: LockoutOptions | false | undefined): ResolvedLockout | undefined {
  if (value === false) return undefined
  const maxFailures = value?.maxFailures ?? 10
  if (!Number.isInteger(maxFailures) || maxFailures < 3 || maxFailures > 100)
    fail('emailAndPassword.lockout.maxFailures', 'use a whole number from 3 to 100.')
  return {
    maxFailures,
    window: seconds('emailAndPassword.lockout.window', value?.window, 15 * MINUTE),
    duration: seconds('emailAndPassword.lockout.duration', value?.duration, 15 * MINUTE),
  }
}

function resolveEmailAndPassword(options: AuthOptions): ResolvedEmailAndPassword {
  const settings = options.emailAndPassword
  const { min, max } = passwordLengths(options)
  if (settings?.requireEmailVerification && !options.emailVerification?.sendVerificationEmail)
    fail(
      'emailAndPassword.requireEmailVerification',
      'set emailVerification.sendVerificationEmail too, or users can never verify.',
    )
  return {
    enabled: settings?.enabled === true,
    disableSignUp: settings?.disableSignUp === true,
    // On by default once a verification email can be sent, so sign-up can't tell anyone
    // which addresses already have an account.
    requireEmailVerification:
      settings?.requireEmailVerification ??
      Boolean(options.emailVerification?.sendVerificationEmail),
    minPasswordLength: min,
    maxPasswordLength: max,
    autoSignIn: settings?.autoSignIn ?? true,
    hasher: settings?.password ?? createScryptHasher(),
    resetPasswordTokenExpiresIn: seconds(
      'emailAndPassword.resetPasswordTokenExpiresIn',
      settings?.resetPasswordTokenExpiresIn,
      30 * MINUTE,
    ),
    revokeSessionsOnPasswordReset: settings?.revokeSessionsOnPasswordReset ?? true,
    passwordHistory: wholeNumber('emailAndPassword.passwordHistory', settings?.passwordHistory, 24),
    leakCheck: leakCheck(settings?.checkLeakedPasswords),
    minPasswordScore: wholeNumber(
      'emailAndPassword.minPasswordScore',
      settings?.minPasswordScore,
      4,
    ),
    blockCommonPasswords: settings?.blockCommonPasswords ?? true,
    contextWords: contextWordsFrom(settings?.contextWords ?? []),
    lockout: lockout(settings?.lockout),
  }
}

function resolveEmailLinks(options: AuthOptions): ResolvedEmailLinks {
  const { confirm = 'auto', confirmURL } = options.emailLinks ?? {}
  if (!['auto', 'always', 'never'].includes(confirm))
    fail('emailLinks.confirm', 'use "auto", "always" or "never".')
  if (confirmURL !== undefined && !/^(?:\/|https?:\/\/)/.test(confirmURL))
    fail('emailLinks.confirmURL', 'use a path such as "/confirm", or a full URL.')
  return { confirm, confirmURL }
}

/**
 * Validates the email and password, email verification and user options.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function resolveAccountSettings(options: AuthOptions): ResolvedAccountSettings {
  const emailAndPassword = resolveEmailAndPassword(options)
  const verification = options.emailVerification
  return {
    emailAndPassword,
    emailLinks: resolveEmailLinks(options),
    emailVerification: {
      sendOnSignUp: verification?.sendOnSignUp ?? emailAndPassword.requireEmailVerification,
      sendOnSignIn: verification?.sendOnSignIn === true,
      autoSignIn: verification?.autoSignInAfterVerification === true,
      expiresIn: seconds('emailVerification.expiresIn', verification?.expiresIn, HOUR),
    },
    changeEmailEnabled: options.user?.changeEmail?.enabled === true,
    deleteUserEnabled: options.user?.deleteUser?.enabled === true,
    deleteGracePeriod: gracePeriod(options.user?.deleteUser?.gracePeriod),
  }
}
