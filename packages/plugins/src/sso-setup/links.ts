import {
  type AuthContext,
  bytesToBase64Url,
  type DataStore,
  type EndpointContext,
  hashToken,
  randomBytes,
} from '@authward/core'
import { parseRoles } from '../access/access'
import { organizationSettings } from '../organization/registry'
import { eq, memberAccess } from '../organization/service'
import type { Member } from '../organization/types'
import type { SsoConnectionRow } from '../sso/types'
import { setupError } from './errors'
import type { ResolvedSsoSetup } from './settings'
import type { SsoSetupLink, SsoSetupLinkRow } from './types'

/** The link table. */
export const LINK_MODEL = 'ssoSetupLink'
const PREFIX = 'agsetup_'
const TOKEN_BYTES = 32
const MAX_TOKEN_LENGTH = 128

type Row = Record<string, unknown>

/** A new link token and its hash. The token itself is never stored. */
export async function newLinkToken(): Promise<{ token: string; tokenHash: string }> {
  const token = `${PREFIX}${bytesToBase64Url(randomBytes(TOKEN_BYTES))}`
  return { token, tokenHash: await hashToken(token) }
}

/** A link without its hash. */
export function publicLink(row: SsoSetupLinkRow, reviewHash: string): SsoSetupLink {
  return {
    id: row.id,
    organizationId: row.organizationId,
    createdBy: row.createdBy,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    connectionIds: row.connectionIds,
    scimTokenIds: row.scimTokens.map((item) => item.id),
    pendingDomains: row.pendingDomains ?? [],
    reviewHash,
    createdAt: row.createdAt,
  }
}

/** Deterministic digest over every artifact waiting for approval on `link`. */
export async function linkDigest(store: DataStore, link: SsoSetupLinkRow): Promise<string> {
  const ids = [...link.connectionIds].sort()
  const connections: Record<string, unknown>[] = []
  for (const id of ids) {
    const row = await store.findOne<SsoConnectionRow & Row>(
      'ssoConnection',
      eq({ id, organizationId: link.organizationId }),
    )
    connections.push(
      row
        ? {
            id: row.id,
            providerId: row.providerId,
            name: row.name,
            issuer: row.issuer,
            clientId: row.clientId,
            clientSecret: row.clientSecret ?? null,
            scopes: row.scopes,
            tokenAuth: row.tokenAuth,
            trustUnverifiedEmail: row.trustUnverifiedEmail,
            groupsClaim: row.groupsClaim,
            roleMapping: row.roleMapping,
            defaultRole: row.defaultRole,
            enabled: row.enabled,
          }
        : { id, missing: true },
    )
  }
  const scimTokens = [...link.scimTokens]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((item) => ({ id: item.id, expiresAt: new Date(item.expiresAt).getTime() }))
  const pendingDomains = [...(link.pendingDomains ?? [])].sort()
  return hashToken(JSON.stringify({ connections, scimTokens, pendingDomains }))
}

/** An organization's links, newest first. */
export function linksOf(context: AuthContext, organizationId: string): Promise<SsoSetupLinkRow[]> {
  return context.store.findMany<SsoSetupLinkRow & Row>(LINK_MODEL, {
    where: eq({ organizationId }),
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: 50,
  })
}

/** The roles that may do this: the option, or owners, whatever the owner role is called. */
function allowedRoles(
  context: AuthContext,
  settings: ResolvedSsoSetup,
  action: 'manage' | 'approve',
): ReadonlySet<string> {
  const { creatorRole } = organizationSettings(context)
  if (action === 'approve') return settings.approverRoles ?? new Set([creatorRole])
  return settings.adminRoles ?? new Set([creatorRole, 'admin'])
}

async function isAdmin(
  context: AuthContext,
  settings: ResolvedSsoSetup,
  organizationId: string,
  userId: string,
  store: DataStore = context.store,
): Promise<boolean> {
  const member = await store.findOne<Member & Row>('member', eq({ organizationId, userId }))
  const roles = allowedRoles(context, settings, 'manage')
  return member !== null && parseRoles(member.role).some((role) => roles.has(role))
}

/**
 * Re-verifies inside a transaction that a link still exists, is neither expired nor finished,
 * and its creator still holds an admin role. Touches the link row to serialize concurrent writes.
 * @throws AuthwardError SSO_SETUP_UNAUTHORIZED
 */
export async function assertLinkLive(
  store: DataStore,
  context: AuthContext,
  settings: ResolvedSsoSetup,
  linkId: string,
): Promise<SsoSetupLinkRow> {
  await store.updateMany(LINK_MODEL, eq({ id: linkId }), {})
  const row = await store.findOne<SsoSetupLinkRow & Row>(LINK_MODEL, eq({ id: linkId }))
  const now = context.now()
  const live =
    row !== null && row.finishedAt == null && new Date(row.expiresAt).getTime() > now.getTime()
  if (!(live && (await isAdmin(context, settings, row.organizationId, row.createdBy, store))))
    throw setupError('SSO_SETUP_UNAUTHORIZED')
  return row
}

/**
 * The signed-in user, who must hold one of `adminRoles` in the organization, or one of
 * `approverRoles` to approve. The
 * organization's own security settings (two-factor, IP allow-list) run first.
 * @throws AuthwardError ORGANIZATION_NOT_FOUND or SSO_SETUP_FORBIDDEN
 */
export async function requireAdmin(
  ctx: EndpointContext,
  settings: ResolvedSsoSetup,
  organizationId: string,
  action: 'manage' | 'approve' = 'manage',
): Promise<string> {
  const access = await memberAccess(ctx, organizationId)
  const roles = allowedRoles(ctx.context, settings, action)
  const allowed = parseRoles(access.member.role).some((role) => roles.has(role))
  if (!allowed) throw setupError('SSO_SETUP_FORBIDDEN')
  return access.user.id
}

/**
 * The link in the `Authorization: Bearer` header. A link works only while it hasn't expired
 * and the admin who made it still holds an admin role, so removing that admin stops their
 * links too. Every failure gets the same answer.
 * @throws AuthwardError SSO_SETUP_UNAUTHORIZED
 */
export async function authenticateLink(
  ctx: EndpointContext,
  settings: ResolvedSsoSetup,
): Promise<SsoSetupLinkRow> {
  const header = ctx.headers.get('authorization') ?? ''
  const token = /^Bearer[ ]+([A-Za-z0-9_-]+)$/i.exec(header.trim())?.[1]
  if (!token?.startsWith(PREFIX) || token.length > MAX_TOKEN_LENGTH)
    throw setupError('SSO_SETUP_UNAUTHORIZED')
  const { context } = ctx
  const row = await context.store.findOne<SsoSetupLinkRow & Row>(
    LINK_MODEL,
    eq({ tokenHash: await hashToken(token) }),
  )
  const now = context.now()
  const live =
    row !== null && row.finishedAt == null && new Date(row.expiresAt).getTime() > now.getTime()
  if (!(live && (await isAdmin(context, settings, row.organizationId, row.createdBy))))
    throw setupError('SSO_SETUP_UNAUTHORIZED')
  const updated = await context.store.update<SsoSetupLinkRow & Row>(
    LINK_MODEL,
    eq({ id: row.id }),
    {
      lastUsedAt: now,
    },
  )
  return updated ?? row
}
