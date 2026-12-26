import type { ImportedTwoFactor, ImportedUser } from '../types'
import {
  banOf,
  clearSecret,
  fallbackName,
  field,
  isTrue,
  linkedAccounts,
  objectOf,
  type Row,
  rowsOf,
  text,
  toDate,
} from './shared'

/** Users from Clerk. Each part has something the other lacks, so give both. */
export interface ClerkExport {
  /** Rows of the CSV from the Clerk dashboard, read with `parseCsv`. It has password hashes. */
  readonly csv?: readonly Row[]
  /**
   * Users from Clerk's Backend API (`GET /v1/users`, or `clerkClient.users.getUserList()`). They
   * have linked accounts, bans and second factors, which the CSV has not.
   */
  readonly users?: readonly Row[]
}

const listed = (value: unknown): string[] =>
  (text(value) ?? '')
    .split('|')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

/** An email address or phone number of an API user, the primary one first. */
function contactOf(user: Row, kind: 'email' | 'phone') {
  const email = kind === 'email'
  const all = rowsOf(
    email
      ? field(user, 'emailAddresses', 'email_addresses')
      : field(user, 'phoneNumbers', 'phone_numbers'),
  )
  const primary = email
    ? field(user, 'primaryEmailAddressId', 'primary_email_address_id')
    : field(user, 'primaryPhoneNumberId', 'primary_phone_number_id')
  const found = all.find((row) => row.id === primary) ?? all[0]
  if (!found) return { value: undefined, verified: false }
  const value = email
    ? field(found, 'emailAddress', 'email_address')
    : field(found, 'phoneNumber', 'phone_number')
  return { value: text(value), verified: objectOf(found.verification).status === 'verified' }
}

function factorOf(csv: Row, user: Row): ImportedTwoFactor | undefined {
  const totpSecret = clearSecret(csv.totp_secret)
  const enabled = isTrue(field(user, 'twoFactorEnabled', 'two_factor_enabled'))
  return totpSecret || enabled ? { totpSecret } : undefined
}

function toUser(csv: Row, user: Row): ImportedUser {
  const apiEmail = contactOf(user, 'email')
  const apiPhone = contactOf(user, 'phone')
  const email = apiEmail.value ?? text(csv.primary_email_address)
  const phoneNumber = apiPhone.value ?? text(csv.primary_phone_number)
  const inCsv = (list: unknown, value: string | undefined) =>
    value !== undefined && listed(list).includes(value.toLowerCase())
  const username = text(user.username) ?? text(csv.username)
  const names = [
    text(field(user, 'firstName', 'first_name')) ?? text(csv.first_name),
    text(field(user, 'lastName', 'last_name')) ?? text(csv.last_name),
  ]
  return {
    id: String(user.id ?? csv.id),
    email,
    name: names.filter(Boolean).join(' ') || username || fallbackName(email, phoneNumber),
    emailVerified: apiEmail.verified || inCsv(csv.verified_email_addresses, email),
    image: text(field(user, 'imageUrl', 'image_url')) ?? text(csv.image_url) ?? null,
    createdAt: toDate(field(user, 'createdAt', 'created_at') ?? csv.created_at),
    passwordHash: text(csv.password_digest) ?? null,
    phoneNumber,
    phoneNumberVerified: apiPhone.verified || inCsv(csv.verified_phone_numbers, phoneNumber),
    username,
    role: text(objectOf(field(user, 'publicMetadata', 'public_metadata')).role),
    ban: banOf(isTrue(user.banned)),
    twoFactor: factorOf(csv, user),
    accounts: linkedAccounts(
      rowsOf(field(user, 'externalAccounts', 'external_accounts')).map((account) => ({
        provider: account.provider,
        id: field(account, 'providerUserId', 'provider_user_id') ?? account.externalId,
      })),
    ),
  }
}

/**
 * Maps Clerk users. The CSV alone has no linked accounts, so users who only signed in with
 * Google or another provider need the API users too, or `accountLinking.trustedProviders`.
 * @example
 * fromClerk({ csv: parseCsv(file), users: apiUsers })
 */
export function fromClerk(data: ClerkExport): ImportedUser[] {
  const csv = new Map((data.csv ?? []).map((row) => [String(row.id), row]))
  const users = new Map((data.users ?? []).map((row) => [String(row.id), row]))
  const ids = new Set([...csv.keys(), ...users.keys()])
  return [...ids].map((id) => toUser(csv.get(id) ?? {}, users.get(id) ?? {}))
}
