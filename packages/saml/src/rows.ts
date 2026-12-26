import type { AuthContext } from '@authward/core'
import type { SamlConnection } from './types'

type Row = Record<string, unknown>
type Where = { field: string; value: unknown }[]

/** A `where` that matches every field given. */
export const eq = (fields: Readonly<Record<string, unknown>>): Where =>
  Object.entries(fields).map(([field, value]) => ({ field, value }))

/** Accounts are keyed by the row id, so a reused provider id can't reach old accounts. */
export const accountProviderId = (connectionId: string): string => `saml-${connectionId}`

/** A connection by id, or `null`. */
export function findConnection(context: AuthContext, id: string): Promise<SamlConnection | null> {
  return context.store.findOne<SamlConnection & Row>('samlConnection', eq({ id }))
}

/** A connection by its provider id, or `null`. */
export function connectionByProvider(
  context: AuthContext,
  providerId: string,
): Promise<SamlConnection | null> {
  return context.store.findOne<SamlConnection & Row>('samlConnection', eq({ providerId }))
}

/** An organization's connections. */
export function connectionsOf(
  context: AuthContext,
  organizationId: string,
): Promise<SamlConnection[]> {
  return context.store.findMany<SamlConnection & Row>('samlConnection', {
    where: eq({ organizationId }),
    limit: 100,
  })
}
