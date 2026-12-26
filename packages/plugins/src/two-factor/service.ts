import {
  type AuthContext,
  claimOnce,
  hashToken,
  openColumn,
  type SealedColumn,
  seal,
} from '@authward/core'
import { fromBase32 } from './base32'
import { useBackupCode, useCode } from './codes'
import { type AnyUser, twoFactorOn, verifiedPhone } from './delivery'
import { verifyTotp } from './totp'
import type { PreferredMethod, ResolvedTwoFactor, TwoFactorMethod, TwoFactorRow } from './types'

export { resolveTwoFactor } from './settings'

/** The key purpose TOTP secrets are encrypted under. */
const SECRET_PURPOSE = 'two-factor-secret'

/** Where TOTP secrets are kept, so a secret rotation can move them. */
export const SECRET_COLUMN: SealedColumn = {
  model: 'twoFactor',
  field: 'secret',
  purpose: SECRET_PURPOSE,
}

/** How long a used backup code stays claimed: longer than any set of codes lives. */
const BACKUP_CLAIM_TTL = 5 * 366 * 24 * 60 * 60

const byUser = (userId: string) => [{ field: 'userId', value: userId }]

/** The user's two-factor row, if any. */
export function findRow(context: AuthContext, userId: string): Promise<TwoFactorRow | null> {
  return context.store.findOne<TwoFactorRow>('twoFactor', byUser(userId))
}

/** Saves changes to the user's row. */
export async function updateRow(
  context: AuthContext,
  userId: string,
  data: Record<string, unknown>,
): Promise<void> {
  await context.store.update('twoFactor', byUser(userId), data)
}

/** Creates or replaces the user's row. */
export async function putRow(
  context: AuthContext,
  userId: string,
  data: {
    secret: string | null
    backupCodes: string[]
    totpConfirmedAt: Date | null
    methods: readonly PreferredMethod[]
  },
): Promise<void> {
  await context.store.deleteMany('twoFactor', byUser(userId))
  await context.store.create('twoFactor', {
    userId,
    lastTotpStep: null,
    pendingSetup: null,
    ...data,
  })
}

/** Encrypts a base32 TOTP secret for storage. */
export const sealSecret = (context: AuthContext, secret: string): Promise<string> =>
  seal(context, SECRET_PURPOSE, secret)

/** The decrypted base32 secret. */
export async function openSecret(context: AuthContext, row: TwoFactorRow): Promise<string | null> {
  return openColumn(context, SECRET_COLUMN, row)
}

/** Checks a code against one secret. Returns its time step, which can be claimed only once. */
export async function claimTotpStep(
  context: AuthContext,
  settings: ResolvedTwoFactor,
  input: { readonly userId: string; readonly secret: string | null; readonly code: string },
  lastStep: number | null,
): Promise<number | null> {
  const { userId, secret, code } = input
  const bytes = secret ? fromBase32(secret) : null
  if (!bytes) return null
  const step = await verifyTotp(bytes, code, context.now().getTime(), {
    digits: settings.digits,
    period: settings.period,
    window: 1,
  })
  if (step === null || (lastStep !== null && step <= lastStep)) return null
  // Two requests with the same code read the same last step, so only one may claim it.
  const kept = (settings.period * 3) | 0
  const key = `${userId}:${await hashToken(secret ?? '')}:${step}`
  return (await claimOnce(context, 'totp-step', key, kept)) ? step : null
}

/** Checks a TOTP code and refuses a code from a time step already used. */
export async function checkTotp(
  context: AuthContext,
  settings: ResolvedTwoFactor,
  row: TwoFactorRow,
  code: string,
): Promise<boolean> {
  const input = { userId: row.userId, secret: await openSecret(context, row), code }
  const step = await claimTotpStep(context, settings, input, row.lastTotpStep)
  if (step === null) return false
  await updateRow(context, row.userId, { lastTotpStep: step })
  return true
}

const ORDER: readonly PreferredMethod[] = ['totp', 'email-otp', 'sms']

/** Sign-in methods that already proved what a code method checks: the mailbox or the phone. */
const SAME_FACTOR: Readonly<Partial<Record<TwoFactorMethod, readonly string[]>>> = {
  'email-otp': ['magic-link', 'email-otp'],
  sms: ['phone-number'],
}

/**
 * Enrolled methods for a persisted `twoFactor` row. Legacy rows without an explicit `methods`
 * list infer TOTP-only when a TOTP secret/confirmation exists (never silently downgrading to
 * email-otp or sms).
 */
function enrolledMethods(
  settings: ResolvedTwoFactor,
  row: TwoFactorRow,
): ReadonlySet<PreferredMethod> {
  if (Array.isArray(row.methods)) return new Set(row.methods)
  if (row.totpConfirmedAt !== null || row.secret !== null) return new Set(['totp'])
  return new Set(settings.method === 'totp' ? ['email-otp', 'sms'] : [settings.method])
}

/**
 * The methods a user can pass during a sign-in. With two-factor on, only explicitly enrolled
 * methods are allowed, and a method checking the same factor as the first step is left out.
 * Without two-factor on, a challenge comes from a risk check, and configured code methods apply.
 */
export async function signInMethods(
  context: AuthContext,
  settings: ResolvedTwoFactor,
  user: AnyUser,
  firstMethod: string,
): Promise<{ row: TwoFactorRow | null; methods: TwoFactorMethod[] }> {
  const on = twoFactorOn(user)
  const row = on ? await findRow(context, user.id) : null
  const all = methodsFor(settings, row, verifiedPhone(user) !== null, on)
  return { row, methods: on ? all.filter((m) => !SAME_FACTOR[m]?.includes(firstMethod)) : all }
}

/**
 * The methods a user can pass right now, preferred first.
 * @param hasPhone whether the user has a verified phone number
 * @param enrolledOnly when true, require an enrolled `twoFactor` row (never downgrade to un-enrolled methods)
 */
export function methodsFor(
  settings: ResolvedTwoFactor,
  row: TwoFactorRow | null,
  hasPhone: boolean,
  enrolledOnly: boolean = row !== null,
): TwoFactorMethod[] {
  if (enrolledOnly && !row) return []
  const enrolled = row ? enrolledMethods(settings, row) : null
  const available: Record<PreferredMethod, boolean> = {
    totp: Boolean(row?.totpConfirmedAt) && (enrolled === null || enrolled.has('totp')),
    'email-otp':
      settings.sendCode !== undefined && (enrolled === null || enrolled.has('email-otp')),
    sms: settings.sendSms !== undefined && hasPhone && (enrolled === null || enrolled.has('sms')),
  }
  const ordered = [settings.method, ...ORDER.filter((m) => m !== settings.method)]
  const methods: TwoFactorMethod[] = ordered.filter((m) => available[m])
  if (row && row.backupCodes.length > 0) methods.push('backup-code')
  return methods
}

/** Checks a code with one method. Backup codes are used up. */
export async function checkCode(
  context: AuthContext,
  settings: ResolvedTwoFactor,
  row: TwoFactorRow | null,
  input: { userId: string; method: TwoFactorMethod; code: string },
): Promise<boolean> {
  if (input.method === 'email-otp')
    return settings.sendCode !== undefined && useCode(context, 'email', input.userId, input.code)
  if (input.method === 'sms')
    return settings.sendSms !== undefined && useCode(context, 'sms', input.userId, input.code)
  if (!row) return false
  if (input.method === 'totp')
    return row.totpConfirmedAt !== null && checkTotp(context, settings, row, input.code)
  const left = await useBackupCode(context, row.backupCodes, input.code)
  if (!left) return false
  // The claim makes a code work once even when two requests race on the same list.
  const used = row.backupCodes.find((stored) => !left.includes(stored)) ?? input.code
  if (!(await claimOnce(context, 'backup-code', `${input.userId}:${used}`, BACKUP_CLAIM_TTL)))
    return false
  await updateRow(context, input.userId, { backupCodes: left })
  return true
}

/** The methods to try for a code when the client doesn't name one, by the code's shape. */
export function candidateMethods(
  code: string,
  methods: readonly TwoFactorMethod[],
): TwoFactorMethod[] {
  const looksLikeBackup = /[a-z-]/i.test(code)
  return methods.filter((m) => (m === 'backup-code') === looksLikeBackup)
}

/** A fresh random TOTP secret: 20 bytes, as RFC 4226 recommends. */
export function newSecretBytes(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(20))
}
