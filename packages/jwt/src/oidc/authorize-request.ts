import type { AuthContext } from '@authward/core'
import {
  AUTHORIZE_FIELDS,
  type AuthorizeFields,
  type AuthorizeRequest,
  checkAuthorizeFields,
} from './authorize-fields'
import { findOidcClient } from './clients'
import { badField, type OidcFailure, readFields } from './oauth'
import { isPushedUri, readPushedRequest } from './pushed-requests'
import { matchesRedirectURI } from './redirect-uri'
import type { OidcClientRow } from './rows'
import type { ResolvedOidc } from './types'

/** Where an error may be sent, once the client and its redirect URI are known to be right. */
export interface ErrorTarget {
  readonly redirectURI: string
  readonly state: string | null
}

/** Why a request failed. Without a `target`, the error is shown and never sent anywhere. */
export type AuthorizeFailure = OidcFailure & { readonly target: ErrorTarget | null }

const shown = (error: OidcFailure['error'], description: string): AuthorizeFailure => ({
  error,
  description,
  target: null,
})

const textOf = (input: unknown, name: string): string | null => {
  const value = (input as Record<string, unknown> | null)?.[name]
  return typeof value === 'string' && value.length <= 2048 ? value : null
}

/**
 * Checks the parameters of an authorization request for a client. The redirect URI comes
 * first: while it is wrong, the error is shown here and never sent to it, so the endpoint
 * can't be used to send users to a site the client did not register.
 */
export function checkAuthorize(
  client: OidcClientRow,
  input: unknown,
  settings: ResolvedOidc,
): AuthorizeRequest | AuthorizeFailure {
  const redirectURI = textOf(input, 'redirect_uri')
  if (!redirectURI) return shown('invalid_request', 'redirect_uri is required once.')
  if (!matchesRedirectURI(client.redirectURIs, redirectURI))
    return shown('invalid_redirect_uri', 'The redirect_uri is not registered for this client.')
  const target = { redirectURI, state: textOf(input, 'state') }
  const read = readFields(input, AUTHORIZE_FIELDS)
  if (!read.ok) return { error: 'invalid_request', description: badField(read.bad), target }
  const result = checkAuthorizeFields(read.fields, client, redirectURI, settings)
  return 'client' in result ? result : { ...result, target }
}

/** The parameters to use: the ones pushed before, or the ones in the link. */
async function parametersOf(
  context: AuthContext,
  query: unknown,
  clientId: string,
): Promise<AuthorizeFields | unknown | AuthorizeFailure> {
  const uri = textOf(query, 'request_uri')
  if (!uri) return query
  if (!isPushedUri(uri))
    return shown('request_uri_not_supported', 'Push the request to /oidc/par first.')
  const pushed = await readPushedRequest(context, uri, clientId)
  return pushed ?? shown('invalid_request_uri', 'The request_uri is wrong, used or expired.')
}

const isFailure = (value: unknown): value is AuthorizeFailure =>
  typeof value === 'object' && value !== null && 'target' in value && 'description' in value

/** Finds the client of an authorization request, then checks the request. */
export async function parseAuthorize(
  context: AuthContext,
  query: unknown,
  settings: ResolvedOidc,
): Promise<AuthorizeRequest | AuthorizeFailure> {
  const clientId = textOf(query, 'client_id')
  if (!clientId) return shown('invalid_request', 'client_id is required once.')
  const parameters = await parametersOf(context, query, clientId)
  if (isFailure(parameters)) return parameters
  const client = await findOidcClient(context, settings, clientId)
  if (!client) return shown('invalid_client', 'The client is unknown.')
  return checkAuthorize(client, parameters, settings)
}
