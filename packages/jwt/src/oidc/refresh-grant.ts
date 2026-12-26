import { type EmitContext, emitEvent } from '@authward/core'
import { grantInfo, mayUse } from './access'
import { requestedScopes } from './authorize-fields'
import { activeUser } from './claims'
import { type GrantResult, stillAllowed, targetProblem } from './code-grant'
import { hasConsent } from './consents'
import { canRefresh, findRefreshGrant, revokeGrant, rotateToken } from './grants'
import type { Provider } from './provider'
import type { GrantRow, OidcClientRow } from './rows'
import { signTokens } from './tokens'

const BAD_TOKEN: GrantResult = {
  ok: false,
  error: 'invalid_grant',
  description: 'The refresh token is wrong, used or expired.',
}

/** The form fields of a refresh. */
export interface RefreshFields {
  readonly refresh_token?: string
  readonly scope?: string
  readonly resource?: string
}

async function reused(ctx: EmitContext, grant: GrantRow): Promise<GrantResult> {
  await revokeGrant(ctx.context, grant.grantId)
  if (grant.status === 'active')
    await emitEvent(ctx, {
      type: 'oidc.refresh-token-reused',
      userId: grant.userId,
      detail: { clientId: grant.clientId },
    })
  return BAD_TOKEN
}

/**
 * Rotates a refresh token: the old one stops working and a new one with the same end date
 * takes its place. A token used twice, or by another client, ends the whole family, since
 * one of the two callers holds a stolen copy (OAuth 2.1 §4.3.1). Revoked consent, a deleted
 * user, a ban and a refusal by `authorize` all end the family too. A narrower `scope` counts
 * for this answer only: the family keeps what was granted.
 */
export async function rotateRefresh(
  ctx: EmitContext,
  provider: Provider,
  client: OidcClientRow,
  fields: RefreshFields,
  dpopKey: string | null,
): Promise<GrantResult> {
  const { context } = ctx
  const { settings } = provider
  const token = fields.refresh_token
  if (!token)
    return { ok: false, error: 'invalid_request', description: 'refresh_token is required.' }
  const found = await findRefreshGrant(context, token)
  if (!found) return BAD_TOKEN
  const { grant } = found
  if (!found.current || grant.clientId !== client.clientId) return reused(ctx, grant)
  if (!canRefresh(context, grant)) return BAD_TOKEN
  if (grant.dpopKey !== null && grant.dpopKey !== dpopKey) return BAD_TOKEN
  const wrongTarget = targetProblem(settings, grant.resource, fields.resource)
  if (wrongTarget) return wrongTarget
  const asked = fields.scope
    ? requestedScopes(fields.scope, new Set(grant.scopes), grant.scopes)
    : grant.scopes
  const scopes = asked && stillAllowed(settings, client, asked)
  if (!scopes || scopes.length === 0)
    return { ok: false, error: 'invalid_scope', description: 'Ask for no more than was granted.' }
  const user = await activeUser(context, grant.userId)
  const allowed =
    user !== null &&
    (await hasConsent(context, grant, scopes)) &&
    (await mayUse(settings, grantInfo(context, user, client, scopes, grant.resource)))
  if (!allowed) {
    await revokeGrant(context, grant.grantId)
    return BAD_TOKEN
  }
  const { resource, grantId, sessionId, authTime } = grant
  const tokens = await signTokens(context, provider, {
    ...{ user, client, scopes, resource, grantId, sessionId, authTime, nonce: null, dpopKey },
  })
  // Last, so a failure above leaves the client with a refresh token that still works.
  const next = await rotateToken(context, grant, token)
  if (!next) return reused(ctx, grant)
  return { ok: true, userId: user.id, body: { ...tokens, refresh_token: next } }
}
