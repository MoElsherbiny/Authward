import { type AuthContext, claimOnce, seal, unseal } from '@authward/core'
import { findOidcClient } from './clients'
import { type IdTokenHint, readIdTokenHint } from './id-token-hint'
import { readFields } from './oauth'
import type { Provider } from './provider'
import { withParams } from './redirect-uri'

const PURPOSE = 'oidc-logout'
const POST_PURPOSE = 'oidc-logout-post'
/** Seconds the user has to answer "Sign out?". */
const LIFETIME = 600
/** Seconds a POST-to-GET sealed logout handle remains redeemable once. */
const POST_LIFETIME = 120
/** Query parameter carrying a short-lived sealed logout handle from POST /oidc/logout. */
export const LOGOUT_POST_PARAM = 'logout_post'
const FIELDS = [
  'id_token_hint',
  'client_id',
  'post_logout_redirect_uri',
  'state',
  'logout_hint',
  'ui_locales',
] as const

/** A checked logout request (OpenID Connect RP-Initiated Logout 1.0). */
export interface LogoutRequest {
  readonly hint: IdTokenHint | null
  readonly clientName: string | null
  /** Where the user goes afterwards, with `state` added, or `null` to stay here. */
  readonly redirectTo: string | null
}

/** A logout request the user has yet to confirm, kept sealed in the page's link. */
export interface PendingLogout {
  readonly sessionId: string
  readonly clientName: string | null
  readonly redirectTo: string | null
}

/**
 * Checks a logout request. The user is sent only to an address the client registered, and
 * only when the client is named by a valid ID token or its id.
 * @returns the request, or what is wrong with it
 */
export async function readLogoutRequest(
  context: AuthContext,
  provider: Provider,
  input: unknown,
): Promise<LogoutRequest | string> {
  const read = readFields(input ?? {}, FIELDS, 8192)
  if (!read.ok) return `${read.bad} is repeated or too long.`
  const { id_token_hint: token, client_id: named, post_logout_redirect_uri: uri } = read.fields
  const hint = token ? await readIdTokenHint(context, provider.jwt, token) : null
  if (hint && named && named !== hint.clientId) return 'client_id is not the one of the ID token.'
  const clientId = hint?.clientId ?? named
  const client = clientId ? await findOidcClient(context, provider.settings, clientId) : null
  if (uri && !client?.postLogoutRedirectURIs?.includes(uri))
    return 'post_logout_redirect_uri is not registered for this client.'
  const state = read.fields.state ?? null
  return {
    hint,
    clientName: client?.name ?? null,
    redirectTo: uri ? withParams(uri, { state }) : null,
  }
}

/** Seals posted logout form fields into a short-lived opaque handle so `id_token_hint` never enters URLs. */
export async function sealLogoutPost(context: AuthContext, input: unknown): Promise<string | null> {
  const read = readFields(input ?? {}, FIELDS, 8192)
  if (!read.ok) return null
  const ends = context.now().getTime() + POST_LIFETIME * 1000
  return seal(context, POST_PURPOSE, JSON.stringify({ fields: read.fields, ends }))
}

/** Opens and consumes a one-time sealed POST logout handle, or `null` when invalid/expired/replayed. */
export async function openLogoutPost(
  context: AuthContext,
  handle: string,
): Promise<Record<string, string> | null> {
  if (handle.length === 0 || handle.length > 16_384) return null
  const text = await unseal(context, POST_PURPOSE, handle)
  if (!text) return null
  const parsed = JSON.parse(text) as { fields?: Record<string, string>; ends?: number }
  if (!parsed.fields || typeof parsed.ends !== 'number' || parsed.ends <= context.now().getTime())
    return null
  const first = await claimOnce(context, POST_PURPOSE, handle, POST_LIFETIME)
  return first ? parsed.fields : null
}

/** Seals a request for the confirmation page, so nobody can change where it leads. */
export function sealLogout(context: AuthContext, pending: PendingLogout): Promise<string> {
  const ends = context.now().getTime() + LIFETIME * 1000
  return seal(context, PURPOSE, JSON.stringify({ ...pending, ends }))
}

/** Opens a sealed request, for the session it was made in and while it lasts. */
export async function openLogout(
  context: AuthContext,
  sealed: string,
  sessionId: string,
): Promise<PendingLogout | null> {
  const text = await unseal(context, PURPOSE, sealed)
  if (!text) return null
  const pending = JSON.parse(text) as PendingLogout & { readonly ends: number }
  const live = pending.ends > context.now().getTime() && pending.sessionId === sessionId
  return live ? pending : null
}
