import type { ImportedUser } from '../types'
import {
  banOf,
  fallbackName,
  isTrue,
  linkedAccounts,
  objectOf,
  type Row,
  rowsOf,
  text,
  toDate,
} from './shared'

const DB_PROVIDERS = new Set([
  'auth0',
  'credential',
  'credentials',
  'username-password',
  'password',
])

/**
 * Parses newline-delimited JSON, the format of Auth0's user export job. Lines that are not
 * JSON objects are left out.
 */
export function parseNdjson(source: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const line of source.split(/\r?\n/)) {
    if (line.trim() === '') continue
    try {
      const value: unknown = JSON.parse(line)
      if (value && typeof value === 'object' && !Array.isArray(value))
        out.push(value as Record<string, unknown>)
    } catch {
      // Not JSON: skip the line.
    }
  }
  return out
}

/** Auth0 users, plus the password hash export Auth0 support provides on request. */
export interface Auth0Export {
  readonly users: readonly Row[]
  /** Rows with `user_id`/`Id` or verified `email` and `passwordHash`. */
  readonly passwordHashes?: readonly Row[]
}

interface HashEntry {
  readonly id: string | undefined
  readonly hash: string
  readonly verified: boolean
}

function idOf(row: Row): string | undefined {
  const raw = row.user_id ?? row.Id
  if (raw === undefined || raw === null) return undefined
  const value = String(raw).trim()
  return value === '' ? undefined : value
}

function hasDatabaseIdentity(row: Row, id: string | undefined): boolean {
  const identities = rowsOf(row.identities)
  if (identities.length > 0) {
    return identities.some((identity) => {
      const provider = text(identity.provider)?.toLowerCase()
      return provider !== undefined && DB_PROVIDERS.has(provider)
    })
  }
  return id?.toLowerCase().startsWith('auth0|') ?? false
}

function recordEmailHash(
  byEmail: Map<string, HashEntry | null>,
  row: Row,
  id: string | undefined,
  hash: string | undefined,
): void {
  const email = text(row.email)?.toLowerCase()
  if (!email) return
  if (byEmail.has(email) || !hash) byEmail.set(email, null)
  else byEmail.set(email, { id, hash, verified: row.email_verified === true })
}

function indexHashes(rows: readonly Row[]) {
  const byId = new Map<string, string | null>()
  const byEmail = new Map<string, HashEntry | null>()
  for (const row of rows) {
    const hash = text(row.passwordHash)
    const id = idOf(row)
    if (id && hash) byId.set(id, byId.has(id) ? null : hash)
    recordEmailHash(byEmail, row, id, hash)
  }
  return { byId, byEmail }
}

function resolvePasswordHash(
  row: Row,
  id: string | undefined,
  email: string | undefined,
  hashes: ReturnType<typeof indexHashes>,
): string | null {
  if (!hasDatabaseIdentity(row, id)) return null
  const inline = text(row.passwordHash)
  if (inline) return inline
  if (id) {
    const matched = hashes.byId.get(id)
    if (matched) return matched
  }
  if (row.email_verified !== true || !email) return null
  const entry = hashes.byEmail.get(email.toLowerCase())
  if (!entry?.verified) return null
  if (id && entry.id && entry.id !== id) return null
  return entry.hash
}

/**
 * Maps Auth0 users. Auth0's bcrypt hashes keep working when you include their export. Blocked
 * users arrive banned.
 */
export function fromAuth0(data: Auth0Export): ImportedUser[] {
  const hashes = indexHashes(data.passwordHashes ?? [])
  return data.users.map((row) => {
    const id = idOf(row)
    const email = text(row.email)
    const phoneNumber = text(row.phone_number)
    const factors = [row.multifactor, row.guardian_authenticators].flat().filter(Boolean)
    return {
      ...(id ? { id } : {}),
      email,
      name: text(row.name) ?? text(row.nickname) ?? fallbackName(email, phoneNumber),
      emailVerified: row.email_verified === true,
      image: text(row.picture) ?? null,
      createdAt: toDate(row.created_at),
      passwordHash: resolvePasswordHash(row, id, email, hashes),
      phoneNumber,
      phoneNumberVerified: row.phone_verified === true,
      username: text(row.username),
      role: text(objectOf(row.app_metadata).role),
      ban: banOf(isTrue(row.blocked)),
      // Auth0 never exports second-factor secrets.
      ...(factors.length > 0 ? { twoFactor: {} } : {}),
      accounts: linkedAccounts(
        rowsOf(row.identities).map((i) => ({ provider: i.provider, id: i.user_id })),
      ),
    } satisfies ImportedUser
  })
}
