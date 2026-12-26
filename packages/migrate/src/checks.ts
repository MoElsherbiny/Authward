import { type AuthContext, normalizeEmail, randomString } from '@authward/core'
import { bcryptCost, DEFAULT_MAX_COST, isBcrypt, MIN_BCRYPT_COST } from './hashes/bcrypt'
import {
  BETTER_AUTH_TAG,
  isAuthwardScryptHash,
  isBetterAuthHash,
  parseFirebaseHash,
} from './hashes/scrypt-formats'
import type { DroppedData, ImportedUser, ImportOptions, ImportSubject, SkipReason } from './types'

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]+$/
const PHONE = /^\+[1-9]\d{6,14}$/
/** Fields with a place of their own in {@link ImportedUser}, never taken from `fields`. */
const OWN_FIELDS = new Set(['id', 'email', 'name', 'emailVerified', 'image', 'createdAt'])
const GUARDED_FIELDS = new Set([
  'role',
  'banned',
  'banReason',
  'banExpires',
  'twoFactorEnabled',
  'phoneNumber',
  'phoneNumberVerified',
  'username',
  'displayUsername',
  'isAnonymous',
  'updatedAt',
])

/** A user checked against this app, ready to be written. */
export interface PlannedUser {
  readonly source: ImportedUser
  readonly subject: ImportSubject
  readonly email: string
  readonly hash: string | null
  readonly twoFactor: ImportedUser['twoFactor']
  /** Values for plugin fields and the app's own fields on the user row. */
  readonly values: Readonly<Record<string, unknown>>
  readonly dropped: readonly Omit<DroppedData, keyof ImportSubject>[]
}

/** Either what to write, or why not. */
export type Plan =
  { readonly user: PlannedUser } | { readonly subject: ImportSubject; readonly reason: SkipReason }

const hasField = (context: AuthContext, name: string): boolean =>
  Object.hasOwn(context.schema.user?.fields ?? {}, name)

/** Why a hash can't be used, or `null` when it can. */
function hashProblem(hash: string, options: ImportOptions): string | null {
  if (options.acceptHash?.(hash)) return null
  if (isAuthwardScryptHash(hash)) return null
  if (hash.startsWith(BETTER_AUTH_TAG) && isBetterAuthHash(hash.slice(BETTER_AUTH_TAG.length)))
    return null
  if (parseFirebaseHash(hash) !== null) return null
  if (!isBcrypt(hash)) return 'not a hash format Authward can check'
  const cost = bcryptCost(hash)
  if (cost < MIN_BCRYPT_COST) return 'not a hash format Authward can check'
  return cost > (options.maxBcryptCost ?? DEFAULT_MAX_COST)
    ? `bcrypt cost ${cost} is above the limit`
    : null
}

type Collector = { values: Record<string, unknown>; dropped: Omit<DroppedData, 'id'>[] }

function planPhone(context: AuthContext, user: ImportedUser, out: Collector): void {
  if (!user.phoneNumber) return
  const number = user.phoneNumber.replace(/[\s().-]/g, '')
  if (!hasField(context, 'phoneNumber'))
    out.dropped.push({ what: 'phone-number', why: 'the phoneNumber plugin is not installed' })
  else if (!PHONE.test(number))
    out.dropped.push({ what: 'phone-number', why: 'not in international form, like +15551234567' })
  else {
    out.values.phoneNumber = number
    out.values.phoneNumberVerified = user.phoneNumberVerified === true
  }
}

function planAdmin(
  context: AuthContext,
  user: ImportedUser,
  options: ImportOptions,
  out: Collector,
): void {
  if (user.ban) {
    out.values.banned = true
    out.values.banReason = user.ban.reason ?? null
    out.values.banExpires = user.ban.expires ?? null
  }
  if (!user.role) return
  const role = options.mapRole ? options.mapRole(user.role) : user.role
  if (role === null) return
  if (hasField(context, 'role')) out.values.role = role
  else out.dropped.push({ what: 'role', why: 'the admin plugin is not installed' })
}

function planUsername(context: AuthContext, user: ImportedUser, out: Collector): void {
  const displayUsername = user.username?.trim()
  const normalizedUsername = user.username?.normalize('NFKC').trim().toLowerCase()
  if (!(displayUsername && normalizedUsername)) return
  if (hasField(context, 'username')) {
    out.values.username = normalizedUsername
    if (hasField(context, 'displayUsername')) out.values.displayUsername = displayUsername
  } else out.dropped.push({ what: 'username', why: 'the username plugin is not installed' })
}

function planFields(context: AuthContext, user: ImportedUser, out: Collector): void {
  planUsername(context, user, out)
  for (const [name, value] of Object.entries(user.fields ?? {})) {
    if (OWN_FIELDS.has(name) || GUARDED_FIELDS.has(name))
      out.dropped.push({ what: 'field', why: `"${name}" has its own place in ImportedUser` })
    else if (hasField(context, name)) out.values[name] = value
    else out.dropped.push({ what: 'field', why: `the user model has no field "${name}"` })
  }
}

/** Whether the ban is still on. */
const isBanned = ({ ban }: ImportedUser, now: Date): boolean =>
  ban !== undefined && (ban.expires === undefined || ban.expires > now)

function subjectOf({ id, phoneNumber }: ImportedUser, email: string): ImportSubject {
  return {
    ...(id ? { id } : {}),
    ...(email ? { email } : {}),
    ...(phoneNumber ? { phoneNumber } : {}),
  }
}

/** The hash to store, or a line in the report when it can't be used. */
function planPassword(user: ImportedUser, options: ImportOptions, out: Collector): string | null {
  if (!user.passwordHash) return null
  const problem = hashProblem(user.passwordHash, options)
  if (problem) out.dropped.push({ what: 'password', why: problem })
  return problem ? null : user.passwordHash
}

/** The second factor to store, or a line in the report when it can't be. */
function planTwoFactor(
  { twoFactor }: ImportedUser,
  options: ImportOptions,
  out: Collector,
): ImportedUser['twoFactor'] {
  if (!twoFactor) return undefined
  if (twoFactor.totpSecret && options.importTwoFactor) return twoFactor
  const why = twoFactor.totpSecret
    ? 'pass importTwoFactor from @authward/plugins to keep it'
    : 'the source does not export its secret'
  out.dropped.push({ what: 'two-factor', why })
  return undefined
}

/** Checks one user against what this app can store. Existing users are looked up later. */
export function planUser(context: AuthContext, user: ImportedUser, options: ImportOptions): Plan {
  const given = normalizeEmail(typeof user.email === 'string' ? user.email : '')
  const subject = subjectOf(user, given)
  if (given && !EMAIL.test(given)) return { subject, reason: 'invalid-email' }
  const banned = isBanned(user, context.now())
  if (banned && !hasField(context, 'banned')) return { subject, reason: 'banned' }
  const out: Collector = { values: {}, dropped: [] }
  planPhone(context, user, out)
  planFields(context, user, out)
  planAdmin(context, banned ? user : { ...user, ban: undefined }, options, out)
  if (!(given || out.values.phoneNumber || out.values.username))
    return { subject, reason: 'no-email' }
  const rawPlaceholder = given ? '' : placeholder(user, options)
  const email = given || normalizeEmail(typeof rawPlaceholder === 'string' ? rawPlaceholder : '')
  if (!EMAIL.test(email)) return { subject, reason: 'invalid-email' }
  let hash = planPassword(user, options, out)
  const twoFactor = planTwoFactor(user, options, out)
  if (user.twoFactor && !twoFactor && hash && !options.allowTwoFactorDowngrade) {
    hash = null
    out.dropped.push({
      what: 'password',
      why: 'two-factor authentication could not be carried over',
    })
  }
  return { user: { source: user, subject, email, hash, twoFactor, ...out } }
}

const placeholder = (user: ImportedUser, options: ImportOptions): string =>
  options.placeholderEmail?.(user) ?? `${randomString(24)}@no-email.invalid`
