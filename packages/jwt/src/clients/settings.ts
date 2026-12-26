import { AuthwardError } from '@authward/core'
import { resourceMap } from '../resources'
import type { ClientCredentialsOptions, ResolvedClientCredentials } from './types'

// RFC 6749 section 3.3: a scope is printable ASCII without spaces, quotes or backslashes.
const SCOPE = /^[\x21\x23-\x5B\x5D-\x7E]{1,64}$/

function fail(message: string): never {
  throw new AuthwardError('INTERNAL_ERROR', { message: `jwt clientCredentials: ${message}` })
}

/** True when the text is one valid scope token. */
export function isScope(value: string): boolean {
  return SCOPE.test(value)
}

/** Fills in defaults and refuses unsafe options at start-up. */
export function resolveClientCredentials(
  options: ClientCredentialsOptions,
  maxLifetime: number,
): ResolvedClientCredentials {
  const scopes = options.scopes ?? []
  if (scopes.length > 100 || !scopes.every(isScope))
    fail('scopes must be at most 100 values of 1 to 64 printable characters, without spaces.')
  const expiresIn = options.expiresIn ?? Math.min(300, maxLifetime)
  if (!Number.isInteger(expiresIn) || expiresIn < 30 || expiresIn > maxLifetime)
    fail(`expiresIn must be a whole number of seconds from 30 to ${maxLifetime}.`)
  const maximumClients = options.maximumClients ?? 100
  if (!Number.isInteger(maximumClients) || maximumClients < 1 || maximumClients > 10_000)
    fail('maximumClients must be a whole number from 1 to 10000.')
  const resources = resourceMap(options.resources ?? [], fail)
  return { scopes: new Set(scopes), resources, expiresIn, maximumClients }
}
