import type { Profile } from '@node-saml/node-saml'
import { samlError } from './errors'
import { hasAttribute } from './message'
import type { SamlResult } from './ticket'
import type { SamlConnection } from './types'

const EMAIL_NAMES = [
  'email',
  'mail',
  'emailaddress',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
  'urn:oid:0.9.2342.19200300.100.1.3',
]
const NAME_NAMES = [
  'displayName',
  'name',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name',
  'http://schemas.microsoft.com/identity/claims/displayname',
  'urn:oid:2.16.840.1.113730.3.1.241',
]
const TRANSIENT = 'urn:oasis:names:tc:SAML:2.0:nameid-format:transient'
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/

type Attributes = Readonly<Record<string, unknown>>

/** The first string value of an attribute, trimmed. */
function first(value: unknown): string | undefined {
  const one = Array.isArray(value) ? value[0] : value
  if (typeof one !== 'string') return undefined
  const trimmed = one.trim()
  return trimmed === '' ? undefined : trimmed.slice(0, 1024)
}

/** Every string value of an attribute. */
function all(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value]
  return list.filter((item): item is string => typeof item === 'string')
}

function pick(attributes: Attributes, named: string | undefined, fallbacks: readonly string[]) {
  if (named) return first(attributes[named])
  for (const name of fallbacks) {
    const found = first(attributes[name])
    if (found) return found
  }
  return undefined
}

function emailOf(profile: Profile, attributes: Attributes, row: SamlConnection) {
  const mapped = pick(attributes, row.attributeMapping.email, EMAIL_NAMES)
  const fromNameId = EMAIL.test(profile.nameID ?? '') ? profile.nameID : undefined
  const email = row.attributeMapping.email ? mapped : (fromNameId ?? mapped)
  return email && EMAIL.test(email) ? email.toLowerCase() : undefined
}

function subjectOf(profile: Profile, attributes: Attributes, row: SamlConnection): string {
  if (row.attributeMapping.subject) {
    const subject = first(attributes[row.attributeMapping.subject])
    if (!subject) throw samlError('SAML_NO_SUBJECT')
    return subject
  }
  // A transient NameID changes at every sign-in, so it can't name an account.
  if (!profile.nameID || profile.nameIDFormat === TRANSIENT) throw samlError('SAML_NO_SUBJECT')
  return profile.nameID.slice(0, 1024)
}

/** The mapped groups the user is in, or `null` when the assertion has no such attribute at all. */
function groupsOf(profile: Profile, attributes: Attributes, row: SamlConnection): string[] | null {
  const name = row.attributeMapping.groups
  if (!name) return null
  // The library leaves out an attribute with no value, which says the user is in no group.
  const sent = Object.hasOwn(attributes, name) || hasAttribute(profile.getAssertionXml?.(), name)
  if (!sent) return null
  const mapped = new Set(row.roleMapping.map(({ group }) => group))
  return all(attributes[name]).filter((group) => mapped.has(group))
}

/**
 * Reads what Authward needs from a checked assertion. Only the groups the connection maps
 * are kept, which is all the role mapping looks at.
 */
export function resultFrom(
  profile: Profile,
  row: SamlConnection,
  relay: string | undefined,
): SamlResult {
  const attributes: Attributes = (profile.attributes as Attributes | undefined) ?? {}
  const inResponseTo = typeof profile.inResponseTo === 'string' ? profile.inResponseTo : undefined
  return {
    connectionId: row.id,
    subject: subjectOf(profile, attributes, row),
    email: emailOf(profile, attributes, row),
    name: pick(attributes, row.attributeMapping.name, NAME_NAMES),
    groups: groupsOf(profile, attributes, row),
    inResponseTo,
    relay,
    nameId: profile.nameID,
    nameIdFormat: profile.nameIDFormat,
    nameQualifier: profile.nameQualifier,
    spNameQualifier: profile.spNameQualifier,
    sessionIndex: typeof profile.sessionIndex === 'string' ? profile.sessionIndex : undefined,
  }
}
