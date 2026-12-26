import type { AuthContext } from '@authward/core'
import { findResource } from '../resources'
import { grantInfo, mayUse } from './access'
import { claimAuthorization, findAuthorization, markReplayed, wasReplayed } from './authorizations'
import { activeUser } from './claims'
import { openGrant, revokeGrant } from './grants'
import type { OidcFailure } from './oauth'
import { checkVerifier } from './pkce'
import type { Provider } from './provider'
import { matchesRedirectURI } from './redirect-uri'
import type { AuthorizationRow, OidcClientRow } from './rows'
import { signTokens, type TokenResponseBody } from './tokens'
import type { ResolvedOidc } from './types'

/** The form fields of an authorization code exchange. */
export interface CodeFields {
  readonly code?: string
  readonly redirect_uri?: string
  readonly code_verifier?: string
  readonly resource?: string
}

/** The tokens of a grant and whose they are, or the error to answer with. */
export type GrantResult =
  | (OidcFailure & { readonly ok: false })
  | {
      readonly ok: true
      readonly userId: string
      readonly body: TokenResponseBody & { readonly refresh_token?: string }
    }

const BAD_CODE: GrantResult = {
  ok: false,
  error: 'invalid_grant',
  description: 'The code is wrong, used or expired.',
}

/** The granted scopes that the provider and the client still have. */
export function stillAllowed(
  settings: ResolvedOidc,
  client: OidcClientRow,
  scopes: readonly string[],
): string[] {
  return scopes.filter((scope) => settings.scopes.has(scope) && client.scopes.includes(scope))
}

/** Why the API of a grant can't get a token now, or `null` when it can. */
export function targetProblem(
  settings: ResolvedOidc,
  granted: string | null,
  asked: string | undefined,
): (OidcFailure & { readonly ok: false }) | null {
  const fail = (description: string) =>
    ({ ok: false, error: 'invalid_target', description }) as const
  const served = granted === null ? null : findResource(settings.resources, granted)
  // An API taken off `resources` gets no new tokens, even from an older grant.
  if (granted !== null && served === null) return fail('The resource is no longer served.')
  // RFC 8707: a resource sent here must be the one the grant is for.
  if (asked !== undefined && (!served || findResource(settings.resources, asked) !== served))
    return fail('The resource is not the one this grant is for.')
  return null
}

/** Whether this exchange matches the request the code was made for. */
async function matches(
  context: AuthContext,
  row: AuthorizationRow,
  client: OidcClientRow,
  fields: CodeFields,
  dpopKey: string | null,
): Promise<boolean> {
  if (row.expiresAt <= context.now() || row.clientId !== client.clientId) return false
  // OAuth 2.1 leaves redirect_uri out here, as PKCE does its work. When sent, it must match.
  if (fields.redirect_uri !== undefined && row.redirectURI !== fields.redirect_uri) return false
  // A redirect URI taken off the client since the code was issued no longer counts.
  if (!matchesRedirectURI(client.redirectURIs, row.redirectURI)) return false
  if (row.dpopKey !== null && row.dpopKey !== dpopKey) return false
  return checkVerifier(fields.code_verifier, row.codeChallenge)
}

/** A code used twice ends the sign-in, whichever of the two uses is still at work. */
async function replayed(context: AuthContext, row: AuthorizationRow): Promise<GrantResult> {
  await markReplayed(context, row.id)
  await revokeGrant(context, row.grantId)
  return BAD_CODE
}

/**
 * Exchanges a code. It must be unused, unexpired, for this client and redirect URI, and
 * its PKCE verifier must match. A code used twice ends the sign-in it stands for, as RFC 6749
 * §4.1.2 advises, since the second use may be an attacker's.
 */
export async function exchangeCode(
  context: AuthContext,
  provider: Provider,
  client: OidcClientRow,
  fields: CodeFields,
  dpopKey: string | null,
): Promise<GrantResult> {
  const { settings } = provider
  if (!fields.code) return { ok: false, error: 'invalid_request', description: 'code is required.' }
  const row = await findAuthorization(context, 'code', fields.code)
  if (!row) return BAD_CODE
  if (row.status !== 'pending' || !(await claimAuthorization(context, row.id)))
    return replayed(context, row)
  if (!(await matches(context, row, client, fields, dpopKey))) return BAD_CODE
  const wrongTarget = targetProblem(settings, row.resource, fields.resource)
  if (wrongTarget) return wrongTarget
  const scopes = stillAllowed(settings, client, row.scopes)
  if (scopes.length === 0)
    return { ok: false, error: 'invalid_scope', description: 'The scopes are no longer served.' }
  const user = await activeUser(context, row.userId)
  const { resource, grantId, sessionId, authTime, nonce } = row
  if (!user || !(await mayUse(settings, grantInfo(context, user, client, scopes, resource))))
    return BAD_CODE
  // A public client's refresh token is bound to its key; a confidential one proves itself anyway.
  const bound = client.secretHash || client.jwks ? null : dpopKey
  const refresh = await openGrant(context, settings, client, row, scopes, bound)
  const tokens = await signTokens(context, provider, {
    ...{ user, client, scopes, resource, grantId, sessionId, authTime, nonce, dpopKey },
  })
  // The second use may have come before the row above existed, so look again.
  if (await wasReplayed(context, row.id)) return replayed(context, row)
  return {
    ok: true,
    userId: user.id,
    body: refresh ? { ...tokens, refresh_token: refresh } : tokens,
  }
}
