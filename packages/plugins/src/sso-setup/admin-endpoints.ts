import { createEndpoint, type DataStore, emitEvent, type StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'
import { eq, type Get, type Post, type Status } from '../shared/endpoint-types'
import { runPluginEndpoint } from './delegate'
import { setupError } from './errors'
import { LINK_MODEL, linkDigest, linksOf, newLinkToken, publicLink, requireAdmin } from './links'
import type { ResolvedSsoSetup } from './settings'
import type { SsoSetupLink, SsoSetupLinkRow } from './types'

const id = z.string().min(1).max(128)

/** Body for `POST /sso-setup/links`. */
export interface CreateSsoSetupLinkBody {
  readonly organizationId: string
}
const createBody: StandardSchemaV1<CreateSsoSetupLinkBody> = z.object({ organizationId: id })

/** Body for the routes that act on one link. */
export interface SsoSetupLinkIdBody {
  readonly organizationId: string
  readonly id: string
}
const linkIdBody: StandardSchemaV1<SsoSetupLinkIdBody> = z.object({ organizationId: id, id })

/** Body for `POST /sso-setup/links/approve`. */
export interface ApproveSsoSetupLinkBody extends SsoSetupLinkIdBody {
  /** Optional `reviewHash` from `listSsoSetupLinks` to assert nothing changed since review. */
  readonly reviewHash?: string | undefined
}
const approveLinkBody: StandardSchemaV1<ApproveSsoSetupLinkBody> = z.object({
  organizationId: id,
  id,
  reviewHash: z.string().min(1).max(128).optional(),
})

/** Query for `GET /sso-setup/links`. */
export interface SsoSetupOrganizationQuery {
  readonly organizationId: string
}
const orgQuery: StandardSchemaV1<SsoSetupOrganizationQuery> = z.object({ organizationId: id })

/** A new link. Show `token` (or `url`) once: only its hash is stored. */
export interface CreatedSsoSetupLink {
  readonly token: string
  /** Your `portalURL` with the token after `#`, or `null` when `portalURL` is not set. */
  readonly url: string | null
  readonly link: SsoSetupLink
}

/** What an approval turned on. */
export interface ApprovedSsoSetup {
  readonly connections: number
  readonly scimTokens: number
}

/** The routes an organization admin uses. They need a signed-in admin. */
export type SsoSetupAdminEndpoints = {
  readonly createSsoSetupLink: Post<'/sso-setup/links', CreateSsoSetupLinkBody, CreatedSsoSetupLink>
  readonly listSsoSetupLinks: Get<'/sso-setup/links', SsoSetupOrganizationQuery, SsoSetupLink[]>
  readonly approveSsoSetupLink: Post<
    '/sso-setup/links/approve',
    ApproveSsoSetupLinkBody,
    ApprovedSsoSetup
  >
  readonly revokeSsoSetupLink: Post<'/sso-setup/links/revoke', SsoSetupLinkIdBody, Status>
}

const MAXIMUM_LIVE_LINKS = 3
type Row = Record<string, unknown>

async function linkIn(
  ctx: Parameters<SsoSetupAdminEndpoints['approveSsoSetupLink']['run']>[0],
): Promise<SsoSetupLinkRow> {
  const row = (await linksOf(ctx.context, ctx.body.organizationId)).find(
    (item) => item.id === ctx.body.id,
  )
  if (!row) throw setupError('SSO_SETUP_NOT_FOUND')
  return row
}

async function enableArtifacts(tx: DataStore, fresh: SsoSetupLinkRow): Promise<ApprovedSsoSetup> {
  const { organizationId } = fresh
  let connections = 0
  for (const connectionId of fresh.connectionIds)
    if (
      await tx.update('ssoConnection', eq({ id: connectionId, organizationId }), { enabled: true })
    )
      connections++
  let scimTokens = 0
  for (const token of fresh.scimTokens) {
    const where = eq({ id: token.id, organizationId })
    if (await tx.update('scimToken', where, { expiresAt: new Date(token.expiresAt) })) scimTokens++
  }
  await tx.update(LINK_MODEL, eq({ id: fresh.id }), {
    connectionIds: [],
    scimTokens: [],
    pendingDomains: [],
    snapshot: null,
  })
  return { connections, scimTokens }
}

/** Turns on what a link made, verifying its reviewed digest and activating staged domains. */
async function approve(
  ctx: Parameters<SsoSetupAdminEndpoints['approveSsoSetupLink']['run']>[0],
  link: SsoSetupLinkRow,
): Promise<ApprovedSsoSetup> {
  const { store } = ctx.context
  const organizationId = link.organizationId
  const expectedDigest = await linkDigest(store, link)
  if (link.snapshot && link.snapshot !== expectedDigest) throw setupError('SSO_SETUP_CHANGED')
  if (ctx.body.reviewHash !== undefined && ctx.body.reviewHash !== expectedDigest)
    throw setupError('SSO_SETUP_CHANGED')
  // Activate portal-verified domains only now, re-checking DNS before anything goes live.
  for (const domain of link.pendingDomains ?? [])
    await runPluginEndpoint(ctx, 'sso', 'verifySsoDomain', { organizationId, domain })
  return store.transaction(async (tx) => {
    await tx.updateMany(LINK_MODEL, eq({ id: link.id }), {})
    const fresh = await tx.findOne<SsoSetupLinkRow & Row>(
      LINK_MODEL,
      eq({ id: link.id, organizationId }),
    )
    if (!fresh) throw setupError('SSO_SETUP_NOT_FOUND')
    if (new Date(fresh.expiresAt).getTime() > ctx.context.now().getTime())
      throw setupError('SSO_SETUP_NOT_FINISHED')
    const currentDigest = await linkDigest(tx, fresh)
    if (currentDigest !== expectedDigest || (fresh.snapshot && fresh.snapshot !== currentDigest))
      throw setupError('SSO_SETUP_CHANGED')
    return enableArtifacts(tx, fresh)
  })
}

/** Builds {@link SsoSetupAdminEndpoints}. */
export function ssoSetupAdminEndpoints(settings: ResolvedSsoSetup): SsoSetupAdminEndpoints {
  /** Makes a link the customer's IT team uses to set up SSO themselves. The link is shown once. */
  const createSsoSetupLink: SsoSetupAdminEndpoints['createSsoSetupLink'] = createEndpoint(
    '/sso-setup/links',
    { method: 'POST', blockImpersonation: true, body: createBody },
    async (ctx): Promise<CreatedSsoSetupLink> => {
      const { organizationId } = ctx.body
      const userId = await requireAdmin(ctx, settings, organizationId)
      const { store } = ctx.context
      const now = ctx.context.now()
      const all = await linksOf(ctx.context, organizationId)
      const live = all.filter((row) => new Date(row.expiresAt).getTime() > now.getTime())
      if (live.length >= MAXIMUM_LIVE_LINKS) throw setupError('SSO_SETUP_LIMIT_REACHED')
      const { token, tokenHash } = await newLinkToken()
      const row = await store.create<SsoSetupLinkRow & Row>(LINK_MODEL, {
        organizationId,
        tokenHash,
        createdBy: userId,
        expiresAt: new Date(now.getTime() + settings.linkLifetime * 1000),
        lastUsedAt: null,
        finishedAt: null,
        snapshot: null,
        connectionIds: [],
        scimTokens: [],
        pendingDomains: [],
      })
      if (!row) throw setupError('SSO_SETUP_FORBIDDEN')
      await emitEvent(ctx, {
        type: 'sso-setup.link-created',
        userId,
        detail: { organizationId, linkId: row.id },
      })
      const url = settings.portalURL ? `${settings.portalURL}#token=${token}` : null
      return { token, url, link: publicLink(row, await linkDigest(store, row)) }
    },
  )

  /** Lists an organization's SSO setup links. */
  const listSsoSetupLinks: SsoSetupAdminEndpoints['listSsoSetupLinks'] = createEndpoint(
    '/sso-setup/links',
    { method: 'GET', query: orgQuery },
    async (ctx): Promise<SsoSetupLink[]> => {
      await requireAdmin(ctx, settings, ctx.query.organizationId)
      const rows = await linksOf(ctx.context, ctx.query.organizationId)
      return Promise.all(
        rows.map(async (row) => publicLink(row, await linkDigest(ctx.context.store, row))),
      )
    },
  )

  /**
   * Approves the connection an IT team set up, so it starts accepting sign-ins. The link must be
   * finished or expired first, so what was reviewed is what gets turned on.
   */
  const approveSsoSetupLink: SsoSetupAdminEndpoints['approveSsoSetupLink'] = createEndpoint(
    '/sso-setup/links/approve',
    { method: 'POST', blockImpersonation: true, body: approveLinkBody },
    async (ctx): Promise<ApprovedSsoSetup> => {
      const { organizationId } = ctx.body
      const userId = await requireAdmin(ctx, settings, organizationId, 'approve')
      const link = await linkIn(ctx)
      // While the link works, whoever holds it could swap what is being approved.
      if (new Date(link.expiresAt).getTime() > ctx.context.now().getTime())
        throw setupError('SSO_SETUP_NOT_FINISHED')
      const result = await approve(ctx, link)
      await emitEvent(ctx, {
        type: 'sso-setup.approved',
        userId,
        detail: { organizationId: ctx.body.organizationId, linkId: ctx.body.id, ...result },
      })
      return result
    },
  )

  /** Cancels an SSO setup link. */
  const revokeSsoSetupLink: SsoSetupAdminEndpoints['revokeSsoSetupLink'] = createEndpoint(
    '/sso-setup/links/revoke',
    { method: 'POST', blockImpersonation: true, body: linkIdBody },
    async (ctx): Promise<Status> => {
      const userId = await requireAdmin(ctx, settings, ctx.body.organizationId)
      const row = await linkIn(ctx)
      await ctx.context.store.delete(LINK_MODEL, eq({ id: row.id }))
      await emitEvent(ctx, {
        type: 'sso-setup.link-revoked',
        userId,
        detail: { organizationId: row.organizationId, linkId: row.id },
      })
      return { status: true }
    },
  )

  return { createSsoSetupLink, listSsoSetupLinks, approveSsoSetupLink, revokeSsoSetupLink }
}
