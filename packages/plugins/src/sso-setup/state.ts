import { authUrl, type EndpointContext } from '@authward/core'
import { eq } from '../shared/endpoint-types'
import { claimOf, type SsoDomainClaim } from '../sso/domain-endpoints'
import { connectionsOf, domainsOf, publicConnection } from '../sso/rows'
import type { SsoConnection } from '../sso/types'
import { hasPlugin } from './delegate'
import type { SsoSetupLinkRow } from './types'

/** A connection, and whether it still waits for an admin to approve it. */
export interface PortalConnection extends SsoConnection {
  readonly pendingApproval: boolean
}

/** What the setup page shows the IT team. Secrets and other links never appear here. */
export interface SsoSetupPortalState {
  readonly organization: { readonly id: string; readonly name: string }
  readonly expiresAt: Date
  /** Add the connection's `providerId` to get the redirect URI to register. */
  readonly redirectURIBase: string
  /** The SCIM base URL, or `null` when the app has no SCIM. */
  readonly scimBaseURL: string | null
  readonly domains: SsoDomainClaim[]
  readonly connections: PortalConnection[]
  /** SCIM tokens made with this link that wait for approval. */
  readonly pendingScimTokens: number
}

/** The setup page's state for a link's organization. */
export async function portalState(
  ctx: EndpointContext,
  link: SsoSetupLinkRow,
): Promise<SsoSetupPortalState> {
  const { context } = ctx
  const organization = await context.store.findOne<{ id: string; name: string }>(
    'organization',
    eq({ id: link.organizationId }),
  )
  const pending = new Set(link.connectionIds)
  const connections = await connectionsOf(context, link.organizationId)
  return {
    organization: { id: link.organizationId, name: organization?.name ?? '' },
    expiresAt: link.expiresAt,
    redirectURIBase: authUrl(ctx, '/sso/callback/'),
    scimBaseURL: hasPlugin(ctx, 'scim') ? authUrl(ctx, '/scim/v2') : null,
    domains: (await domainsOf(context, link.organizationId)).map(claimOf),
    connections: connections.map((row) => ({
      ...publicConnection(row),
      pendingApproval: pending.has(row.id),
    })),
    pendingScimTokens: link.scimTokens.length,
  }
}
