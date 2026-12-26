import type { AuthContext } from '@authward/core'
import { eq } from '../shared/endpoint-types'
import type { SsoConnection, SsoConnectionRow, SsoDomain } from './types'

type Row = Record<string, unknown>

/** Drops the sealed secret, so it never leaves the server. */
export function publicConnection(row: SsoConnectionRow): SsoConnection {
  const { clientSecret: _secret, ...rest } = row
  return rest
}

/** A connection by id, or `null`. */
export function findConnection(context: AuthContext, id: string): Promise<SsoConnectionRow | null> {
  return context.store.findOne<SsoConnectionRow & Row>('ssoConnection', eq({ id }))
}

/** A connection by its provider id, or `null`. */
export function connectionByProvider(
  context: AuthContext,
  providerId: string,
): Promise<SsoConnectionRow | null> {
  return context.store.findOne<SsoConnectionRow & Row>('ssoConnection', eq({ providerId }))
}

/** An organization's connections. */
export function connectionsOf(
  context: AuthContext,
  organizationId: string,
): Promise<SsoConnectionRow[]> {
  return context.store.findMany<SsoConnectionRow & Row>('ssoConnection', {
    where: eq({ organizationId }),
    limit: 100,
  })
}

/** An organization's domains. */
export function domainsOf(context: AuthContext, organizationId: string): Promise<SsoDomain[]> {
  return context.store.findMany<SsoDomain & Row>('ssoDomain', {
    where: eq({ organizationId }),
    limit: 500,
  })
}

/**
 * The organization that verified a domain, if any. A unique key makes that one at most. The
 * domain is compared again in code, because some databases ignore accents.
 */
export async function verifiedOwner(
  context: AuthContext,
  domain: string,
): Promise<SsoDomain | null> {
  const row = await context.store.findOne<SsoDomain & Row>('ssoDomain', eq({ claimKey: domain }))
  return row?.domain === domain ? row : null
}

/** Whether the organization exists. */
export async function organizationExists(context: AuthContext, id: string): Promise<boolean> {
  return (await context.store.findOne('organization', eq({ id }))) !== null
}

export { eq }
