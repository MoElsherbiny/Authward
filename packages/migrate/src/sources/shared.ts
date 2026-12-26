import { mapProvider } from '../providers'
import type { ImportedAccount, ImportedBan } from '../types'

/** A plain row from an export file or a database. */
export type Row = Readonly<Record<string, unknown>>

/** Milliseconds from a whole number of seconds, milliseconds or microseconds since 1970. */
function epoch(digits: string): number {
  const value = Number(digits)
  if (digits.length <= 11) return value * 1000
  return digits.length <= 14 ? value : value / 1000
}

/**
 * A date from an ISO string, a Date, or seconds, milliseconds or microseconds since 1970, told
 * apart by their length. Undefined when unreadable.
 */
export function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const raw = String(value).trim()
  const date = /^\d{9,16}$/.test(raw) ? new Date(epoch(raw)) : new Date(raw)
  return Number.isNaN(date.getTime()) ? undefined : date
}

/** A trimmed string, or undefined when empty or not a string. */
export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/** A field that may be spelled in camelCase or snake_case. */
export function field(row: Row, camel: string, snake: string): unknown {
  return row[camel] ?? row[snake]
}

/** Groups rows by their user id column. */
export function byUserId(
  rows: readonly Row[],
  camel = 'userId',
  snake = 'user_id',
): Map<string, Row[]> {
  const groups = new Map<string, Row[]>()
  for (const row of rows) {
    const key = String(field(row, camel, snake) ?? '')
    const list = groups.get(key)
    if (list) list.push(row)
    else groups.set(key, [row])
  }
  return groups
}

/** Linked accounts mapped to Authward provider ids, without the email and password one. */
export function linkedAccounts(
  pairs: readonly { readonly provider: unknown; readonly id: unknown }[],
): ImportedAccount[] {
  const out: ImportedAccount[] = []
  const seen = new Set<string>()
  for (const pair of pairs) {
    const provider = text(pair.provider)
    const accountId = text(String(pair.id ?? ''))
    if (!provider || !accountId) continue
    const providerId = mapProvider(provider)
    const key = `${providerId}:${accountId}`
    if (!providerId || seen.has(key)) continue
    seen.add(key)
    out.push({ providerId, accountId })
  }
  return out
}

/** A display name for a user who has none: the part of the email before the @, or the number. */
export function fallbackName(email: string | undefined, phoneNumber?: string): string {
  return email?.split('@')[0] || phoneNumber || 'User'
}

/** A list field, such as Firebase's providerUserInfo, as rows. */
export function rowsOf(value: unknown): Row[] {
  return Array.isArray(value)
    ? value.filter((item): item is Row => !!item && typeof item === 'object')
    : []
}

/** True for the ways databases and exports write yes. */
export const isTrue = (value: unknown): boolean =>
  value === true || value === 1 || value === 'true' || value === '1' || value === 't'

/** An object that may arrive as JSON text, or an empty one. */
export function objectOf(value: unknown): Row {
  if (typeof value === 'string') {
    try {
      return objectOf(JSON.parse(value))
    } catch {
      return {}
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

/** A ban while `active`, with its reason and end when known. */
export function banOf(
  active: boolean,
  reason?: unknown,
  expires?: unknown,
): ImportedBan | undefined {
  if (!active) return undefined
  const end = toDate(expires)
  const why = text(reason)
  return { ...(why ? { reason: why } : {}), ...(end ? { expires: end } : {}) }
}

/** The secret of an authenticator app when it is in clear base32, not encrypted. */
export function clearSecret(value: unknown): string | undefined {
  const secret = text(value)?.toUpperCase().replace(/[\s=]/g, '')
  return secret && /^[A-Z2-7]{16,}$/.test(secret) ? secret : undefined
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** The base32 of a text's bytes, the form authenticator secrets are shared in. */
export function toBase32(value: string): string {
  let bits = 0
  let held = 0
  let out = ''
  for (const byte of new TextEncoder().encode(value)) {
    held = ((held << 8) | byte) & 0xffff
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += BASE32[(held >>> bits) & 31]
    }
  }
  return bits > 0 ? out + BASE32[(held << (5 - bits)) & 31] : out
}
