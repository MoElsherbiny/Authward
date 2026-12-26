import {
  createEndpoint,
  type EndpointContext,
  emitEvent,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import type { CreatedScimToken } from '../scim/token-endpoints'
import type { Get, Post, Status } from '../shared/endpoint-types'
import type { SsoDomainClaim } from '../sso/domain-endpoints'
import type { CreateConnectionBody, UpdateConnectionBody } from '../sso/schemas'
import type { SsoConnection, SsoDomain } from '../sso/types'
import { runPluginEndpoint } from './delegate'
import { authenticateLink } from './links'
import {
  createPortalConnection,
  createPortalScimToken,
  finishPortalLink,
  updatePortalConnection,
  verifyPortalDomain,
} from './portal-mutations'
import type { ResolvedSsoSetup } from './settings'
import { portalState, type SsoSetupPortalState } from './state'
import type { SsoSetupLinkRow } from './types'

/** Body for the portal's domain routes. */
export interface PortalDomainBody {
  readonly domain: string
}
const domainBody: StandardSchemaV1<PortalDomainBody> = z.object({ domain: z.string().max(253) })

/** Body for a new connection. The SSO plugin's own schema checks every field. */
export type PortalConnectionBody = Omit<
  CreateConnectionBody,
  'organizationId' | 'enabled' | 'trustUnverifiedEmail'
>
/** Body for changing a connection this link made. */
export type PortalConnectionUpdateBody = Omit<
  UpdateConnectionBody,
  'enabled' | 'trustUnverifiedEmail' | 'onlyIfDisabled'
>
/** Body for a new SCIM token. */
export interface PortalScimTokenBody {
  readonly name: string
}

const loose = z.record(z.string(), z.unknown())
const connectionBody = loose as unknown as StandardSchemaV1<PortalConnectionBody>
const updateBody = loose as unknown as StandardSchemaV1<PortalConnectionUpdateBody>
const scimBody: StandardSchemaV1<PortalScimTokenBody> = z.object({ name: z.string().max(100) })

/** The routes the IT team uses, with the link in `Authorization: Bearer`. */
export type SsoSetupPortalEndpoints = {
  readonly ssoSetupPortal: Get<'/sso-setup/portal', undefined, SsoSetupPortalState>
  readonly ssoSetupClaimDomain: Post<'/sso-setup/portal/domains', PortalDomainBody, SsoDomainClaim>
  readonly ssoSetupVerifyDomain: Post<
    '/sso-setup/portal/domains/verify',
    PortalDomainBody,
    SsoDomain
  >
  readonly ssoSetupCreateConnection: Post<
    '/sso-setup/portal/connections',
    PortalConnectionBody,
    SsoConnection
  >
  readonly ssoSetupUpdateConnection: Post<
    '/sso-setup/portal/connections/update',
    PortalConnectionUpdateBody,
    SsoConnection
  >
  readonly ssoSetupCreateScimToken: Post<
    '/sso-setup/portal/scim-tokens',
    PortalScimTokenBody,
    CreatedScimToken
  >
  readonly ssoSetupFinish: Post<'/sso-setup/portal/finish', undefined, Status>
}

type Row = Record<string, unknown>

/** The link, plus headers that keep portal answers out of caches and referrers. */
async function portalLink(
  ctx: EndpointContext,
  settings: ResolvedSsoSetup,
): Promise<SsoSetupLinkRow> {
  ctx.setHeader('cache-control', 'no-store')
  ctx.setHeader('referrer-policy', 'no-referrer')
  return authenticateLink(ctx, settings)
}

async function record(ctx: EndpointContext, link: SsoSetupLinkRow, action: string): Promise<void> {
  await emitEvent(ctx, {
    type: `sso-setup.${action}`,
    userId: null,
    detail: { organizationId: link.organizationId, linkId: link.id },
  })
}

/** Builds {@link SsoSetupPortalEndpoints}. */
export function ssoSetupPortalEndpoints(settings: ResolvedSsoSetup): SsoSetupPortalEndpoints {
  /** The IT team's view of the setup: the organization, what to configure and progress so far. */
  const ssoSetupPortal: SsoSetupPortalEndpoints['ssoSetupPortal'] = createEndpoint(
    '/sso-setup/portal',
    { method: 'GET' },
    async (ctx) => portalState(ctx, await portalLink(ctx, settings)),
  )

  /** The IT team claims an email domain and gets the TXT record to publish. */
  const ssoSetupClaimDomain: SsoSetupPortalEndpoints['ssoSetupClaimDomain'] = createEndpoint(
    '/sso-setup/portal/domains',
    { method: 'POST', body: domainBody },
    async (ctx): Promise<SsoDomainClaim> => {
      const link = await portalLink(ctx, settings)
      const body = { organizationId: link.organizationId, domain: ctx.body.domain }
      const result = await runPluginEndpoint<SsoDomainClaim>(ctx, 'sso', 'createSsoDomain', body)
      await record(ctx, link, 'domain-claimed')
      return result
    },
  )

  /** The IT team checks DNS for a domain; it stays pending until an admin approves the link. */
  const ssoSetupVerifyDomain: SsoSetupPortalEndpoints['ssoSetupVerifyDomain'] = createEndpoint(
    '/sso-setup/portal/domains/verify',
    { method: 'POST', body: domainBody },
    async (ctx): Promise<SsoDomain> => {
      const link = await portalLink(ctx, settings)
      const result = await verifyPortalDomain(ctx, settings, link, ctx.body.domain)
      await record(ctx, link, 'domain-verified')
      return result
    },
  )

  /** The IT team adds their OpenID Connect connection. */
  const ssoSetupCreateConnection: SsoSetupPortalEndpoints['ssoSetupCreateConnection'] =
    createEndpoint(
      '/sso-setup/portal/connections',
      { method: 'POST', body: connectionBody },
      async (ctx): Promise<SsoConnection> => {
        const link = await portalLink(ctx, settings)
        const created = await createPortalConnection(
          ctx,
          settings,
          link,
          ctx.body as unknown as Row,
        )
        await record(ctx, link, 'connection-created')
        return created
      },
    )

  /** The IT team changes the connection they added. */
  const ssoSetupUpdateConnection: SsoSetupPortalEndpoints['ssoSetupUpdateConnection'] =
    createEndpoint(
      '/sso-setup/portal/connections/update',
      { method: 'POST', body: updateBody },
      async (ctx): Promise<SsoConnection> => {
        const link = await portalLink(ctx, settings)
        const updated = await updatePortalConnection(
          ctx,
          settings,
          link,
          ctx.body as unknown as Row,
        )
        await record(ctx, link, 'connection-updated')
        return updated
      },
    )

  /** The IT team makes a SCIM token for user provisioning. The token is shown once. */
  const ssoSetupCreateScimToken: SsoSetupPortalEndpoints['ssoSetupCreateScimToken'] =
    createEndpoint(
      '/sso-setup/portal/scim-tokens',
      { method: 'POST', body: scimBody },
      async (ctx): Promise<CreatedScimToken> => {
        const link = await portalLink(ctx, settings)
        const created = await createPortalScimToken(ctx, settings, link, ctx.body.name)
        await record(ctx, link, 'scim-token-created')
        return created
      },
    )

  /** The IT team marks the setup done and sends it for approval. */
  const ssoSetupFinish: SsoSetupPortalEndpoints['ssoSetupFinish'] = createEndpoint(
    '/sso-setup/portal/finish',
    { method: 'POST' },
    async (ctx): Promise<Status> => {
      const link = await portalLink(ctx, settings)
      await finishPortalLink(ctx, settings, link)
      await record(ctx, link, 'finished')
      return { status: true }
    },
  )

  return {
    ssoSetupPortal,
    ssoSetupClaimDomain,
    ssoSetupVerifyDomain,
    ssoSetupCreateConnection,
    ssoSetupUpdateConnection,
    ssoSetupCreateScimToken,
    ssoSetupFinish,
  }
}
