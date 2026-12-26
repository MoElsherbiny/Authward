import { normalizeEmail } from '@authward/core'
import { scimProblem } from './protocol'

type Json = Record<string, unknown>

/** The parts of a SCIM user Authward keeps. */
export interface ScimUserInput {
  readonly userName: string
  readonly email: string
  readonly externalId: string | null
  readonly displayName: string | null
  readonly active: boolean
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,253}$/
const MAX = 320

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A trimmed string of at most `max` characters, or `null`. */
export function text(value: unknown, max: number = MAX): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed.slice(0, max)
}

/** SCIM booleans. Microsoft Entra ID sends `"True"` and `"False"` as strings. */
export function bool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (lower === 'true') return true
    if (lower === 'false') return false
  }
  if (value === undefined) return fallback
  throw scimProblem('SCIM_INVALID_VALUE', 'active must be true or false.')
}

/** The primary email, else the first one, else `null`. */
function primaryEmail(emails: unknown): string | null {
  if (!Array.isArray(emails)) return null
  const items = emails.filter(isObject).slice(0, 20)
  const chosen = items.find((item) => item.primary === true || item.primary === 'true') ?? items[0]
  return chosen ? text(chosen.value) : null
}

/** The name to show: displayName, then name.formatted, then given and family names. */
function nameOf(body: Json): string | null {
  const name = isObject(body.name) ? body.name : {}
  const joined = [text(name.givenName, 100), text(name.familyName, 100)].filter(Boolean).join(' ')
  return text(body.displayName, 200) ?? text(name.formatted, 200) ?? text(joined, 200)
}

/** A checked, lower-cased email. */
export function checkedEmail(value: string): string {
  const email = normalizeEmail(value)
  if (!EMAIL.test(email) || email.length > MAX)
    throw scimProblem('SCIM_INVALID_VALUE', 'The user needs a valid email address.')
  return email
}

/**
 * Reads a SCIM user from a POST or PUT body. The email is the primary email, or the
 * userName when that is an email address, as Okta and Entra ID send it.
 * @param activeNow what `active` is when the body leaves it out: a new user is on, and a
 * replaced one stays as they are, so an update never switches someone back on by accident
 * @throws AuthwardError SCIM_INVALID_SYNTAX, SCIM_INVALID_VALUE
 */
export function parseUser(body: unknown, activeNow = true): ScimUserInput {
  if (!isObject(body)) throw scimProblem('SCIM_INVALID_SYNTAX', 'Send a SCIM user as JSON.')
  const userName = text(body.userName)
  if (!userName) throw scimProblem('SCIM_INVALID_VALUE', 'userName is required.')
  return {
    userName,
    email: checkedEmail(primaryEmail(body.emails) ?? userName),
    externalId: text(body.externalId, 255),
    displayName: nameOf(body),
    active: bool(body.active, activeNow),
  }
}

/** Reads `{ value }` pairs, such as an Entra ID patch value. */
export function asObject(value: unknown): Json {
  return isObject(value) ? value : {}
}
