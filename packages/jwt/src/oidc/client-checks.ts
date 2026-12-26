import { AuthwardError, isPublicHttpsUrl } from '@authward/core'
import { parseUrl, resourceMap } from '../resources'
import type { UpdateOidcClientBody } from './client-schemas'
import { isConfidential } from './clients'
import { describeRedirect, isAllowedRedirectURI } from './redirect-uri'
import type { OidcClientRow } from './rows'
import type { ResolvedOidc } from './types'

function invalid(message: string): never {
  throw new AuthwardError('VALIDATION_ERROR', { message })
}

/**
 * The checked redirect URIs.
 * @param native whether app schemes such as `com.example.app:` are allowed
 * @throws AuthwardError VALIDATION_ERROR
 */
function checkRedirectURIs(
  settings: ResolvedOidc,
  list: readonly string[],
  native: boolean,
): string[] {
  const rules = { native, appSchemes: native ? settings.appSchemes : new Set<string>() }
  if (list.some((uri) => !isAllowedRedirectURI(uri, rules)))
    invalid(
      'Redirect URIs must be https, http on a loopback address, or an app scheme such as com.example.app:/cb, with no fragment.',
    )
  return [...new Set(list)]
}

/**
 * The checked scopes.
 * @throws AuthwardError VALIDATION_ERROR
 */
function checkClientScopes(list: readonly string[], allowed: ReadonlySet<string>): string[] {
  const unknown = list.filter((scope) => !allowed.has(scope))
  if (unknown.length > 0) invalid(`Unknown scopes: ${unknown.join(', ')}.`)
  return [...new Set(list)]
}

/** Whether back-channel logout may call this address: public, or listed as your own. */
export function isLogoutTarget(settings: ResolvedOidc, uri: string): boolean {
  const url = parseUrl(uri)
  if (!url || uri.includes('#') || url.username || url.password) return false
  const web = url.protocol === 'https:' || url.protocol === 'http:'
  return (web && settings.internalHosts.has(url.hostname)) || isPublicHttpsUrl(uri)
}

function checkLogoutTarget(settings: ResolvedOidc, uri: string | null): string | null {
  if (uri !== null && !isLogoutTarget(settings, uri))
    invalid('backchannelLogoutURI must be a public https URL, or on a host in internalHosts.')
  return uri
}

/**
 * The columns to store for the fields of a create or update body.
 * @throws AuthwardError VALIDATION_ERROR
 */
export function clientColumns(
  settings: ResolvedOidc,
  body: Omit<UpdateOidcClientBody, 'clientId'>,
  confidential: boolean,
): Partial<OidcClientRow> {
  const { redirectURIs, scopes, postLogoutRedirectURIs, backchannelLogoutURI, introspects } = body
  const { name, skipConsent, disabled, idTokenAlgorithm, jwks } = body
  const stop = (message: string): never => invalid(message)
  return {
    ...(name === undefined ? {} : { name }),
    ...(skipConsent === undefined ? {} : { skipConsent }),
    ...(disabled === undefined ? {} : { disabled }),
    ...(idTokenAlgorithm === undefined ? {} : { idTokenAlgorithm }),
    ...(jwks === undefined ? {} : { jwks }),
    ...(redirectURIs && { redirectURIs: checkRedirectURIs(settings, redirectURIs, !confidential) }),
    ...(scopes && { scopes: checkClientScopes(scopes, settings.scopes) }),
    ...(postLogoutRedirectURIs && {
      postLogoutRedirectURIs: checkRedirectURIs(settings, postLogoutRedirectURIs, !confidential),
    }),
    ...(introspects && { introspects: [...resourceMap(introspects, stop).values()] }),
    ...(backchannelLogoutURI === undefined
      ? {}
      : { backchannelLogoutURI: checkLogoutTarget(settings, backchannelLogoutURI) }),
  }
}

/**
 * Refuses settings that do not go together.
 * @throws AuthwardError VALIDATION_ERROR
 */
export function checkTogether(client: OidcClientRow): void {
  const confidential = isConfidential(client)
  if (!confidential && client.introspects?.length)
    invalid('Only a confidential client can have introspects.')
  // Any program on the device can pose as a native app, so its user is always asked.
  const native = client.redirectURIs.some((uri) => describeRedirect(uri).kind !== 'web')
  if (client.skipConsent && !confidential && native)
    invalid('A public client with a loopback or app redirect URI can not skip consent.')
}
