import { AuthwardError } from '@authward/core'
import type { PrivacyOptions, ResolvedPrivacy } from './types'

function invalid(text: string): AuthwardError {
  return new AuthwardError('BAD_REQUEST', { message: `Invalid option privacy.${text}` })
}

const wholeDays = (days: number, low: number, high: number): boolean =>
  Number.isInteger(days) && days >= low && days <= high

function checkInactivity(options: PrivacyOptions): void {
  const { inactiveUserDays, inactiveNoticeDays, sendInactiveNotice } = options
  if (inactiveUserDays !== undefined && !wholeDays(inactiveUserDays, 30, 36_500))
    throw invalid('inactiveUserDays: use whole days from 30 to 36500.')
  if (inactiveNoticeDays !== undefined && !wholeDays(inactiveNoticeDays, 1, 365))
    throw invalid('inactiveNoticeDays: use whole days from 1 to 365.')
  if (inactiveUserDays !== undefined && sendInactiveNotice === undefined)
    throw invalid(
      'sendInactiveNotice: with inactiveUserDays, email the user before their account goes. Pass false if you warn them another way.',
    )
}

const DEFAULT_CONSENT_PATHS = [
  '/sign-up/email',
  '/sign-up/username',
  '/sign-up/passkey',
  '/sign-in/anonymous',
] as const

/** Checks the options and fills in defaults. */
export function resolvePrivacy(options: PrivacyOptions): ResolvedPrivacy {
  checkInactivity(options)
  for (const [purpose, entry] of Object.entries(options.consents ?? {})) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(purpose) || !entry.version)
      throw invalid(`consents.${purpose.slice(0, 64)}: use a short name and a version.`)
  }
  return {
    consents: options.consents ?? {},
    consentPaths: new Set(options.consentPaths ?? DEFAULT_CONSENT_PATHS),
    userModels: options.userModels ?? {},
    onErase: options.onErase ?? null,
    eraseAuditLog: options.eraseAuditLog ?? true,
    inactiveUserDays: options.inactiveUserDays ?? null,
    inactiveNoticeDays: options.inactiveNoticeDays ?? 14,
    sendInactiveNotice: options.sendInactiveNotice || null,
  }
}
