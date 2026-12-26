import { AuthwardError } from '@authward/core'
import type { ResolvedTwoFactor, TwoFactorOptions } from './types'

const invalid = (message: string): AuthwardError =>
  new AuthwardError('INVALID_OPTIONS', { message: `Invalid option twoFactor.${message}` })

function checkedInt(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
  field: string,
): number {
  const n = value ?? fallback
  if (!Number.isInteger(n) || n < min || n > max)
    throw invalid(`${field}: use a whole number from ${min} to ${max}.`)
  return n
}

function resolveStepUp(options: TwoFactorOptions): ResolvedTwoFactor['stepUp'] {
  if (!options.stepUp) return null
  const given = options.stepUp === true ? {} : options.stepUp
  const maxAge = checkedInt(given.maxAge, 600, 1, 86_400, 'stepUp.maxAge')
  return { paths: given.paths ?? null, extraPaths: given.extraPaths ?? [], maxAge }
}

/** Fills in defaults and checks every numeric and delivery option bound. */
export function resolveTwoFactor(options: TwoFactorOptions): ResolvedTwoFactor {
  const method = options.method ?? 'totp'
  if (method === 'email-otp' && !options.otp?.sendCode)
    throw invalid('otp.sendCode: method "email-otp" needs it.')
  if (method === 'sms' && !options.sms?.sendCode)
    throw invalid('sms.sendCode: method "sms" needs it.')
  const digits = options.totp?.digits ?? 6
  if (digits !== 6 && digits !== 8) throw invalid('totp.digits: must be 6 or 8.')
  return {
    method,
    issuer: options.issuer,
    digits,
    period: checkedInt(options.totp?.period, 30, 15, 120, 'totp.period'),
    otpLength: checkedInt(options.otp?.length, 6, 6, 10, 'otp.length'),
    otpExpiresIn: checkedInt(options.otp?.expiresIn, 300, 60, 900, 'otp.expiresIn'),
    sendCode: options.otp?.sendCode,
    sendSms: options.sms?.sendCode,
    backupCodeAmount: checkedInt(options.backupCodes?.amount, 10, 1, 20, 'backupCodes.amount'),
    stepUp: resolveStepUp(options),
  }
}
