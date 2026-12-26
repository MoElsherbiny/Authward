import type { ClientResult } from '@authward/client'

type Row = Readonly<Record<string, unknown>>

export function ok<T>(data: T): ClientResult<T> {
  return { data, error: null }
}

export const chrome: string =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit Chrome/120 Safari/537'

export function session(id: string, userAgent: string): Row {
  return {
    id,
    userId: 'u1',
    userAgent,
    ipAddress: null,
    expiresAt: '2027-01-01T00:00:00Z',
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-21T10:00:00Z',
  }
}

export function member(id: string, name: string, role: string): Row {
  const userId = `u-${id}`
  return {
    id,
    organizationId: 'o1',
    userId,
    role,
    user: { id: userId, name, email: `${name.toLowerCase()}@example.com`, image: null },
  }
}

export const orgs: readonly Row[] = [
  { id: 'o1', name: 'Acme', slug: 'acme', logo: null },
  { id: 'o2', name: 'Northwind', slug: 'northwind', logo: null },
]
