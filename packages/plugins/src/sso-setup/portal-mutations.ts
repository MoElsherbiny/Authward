import { type EndpointContext, emitEvent } from '@authward/core'
import { type CreatedScimToken, createSuspendedScimToken } from '../scim/token-endpoints'
import { eq } from '../shared/endpoint-types'
import { checkIssuer, checkRoles, connectionColumns } from '../sso/connection-endpoints'
import { ssoError } from '../sso/errors'
import { ssoRuntimeOf } from '../sso/plugin'
import { accountProviderId } from '../sso/provider'
import { publishedRecords, recordValue } from '../sso/recheck'
import { domainsOf, publicConnection, verifiedOwner } from '../sso/rows'
import { createConnectionBody, domainBody, updateConnectionBody } from '../sso/schemas'
import type { SsoConnection, SsoConnectionRow, SsoDomain } from '../sso/types'
import { hasPlugin, validateBody } from './delegate'
import { setupError } from './errors'
import { checkIssuerHost } from './issuer'
import { assertLinkLive, LINK_MODEL, linkDigest } from './links'
import type { ResolvedSsoSetup } from './settings'
import type { SsoSetupLinkRow } from './types'

type Row = Record<string, unknown>

/** Leaves out what only the app's own admins decide. */
function withoutEnabled(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const {
    enabled: _enabled,
    organizationId: _organizationId,
    trustUnverifiedEmail: _trust,
    onlyIfDisabled: _onlyIfDisabled,
    ...rest
  } = body
  return rest
}

/**
 * Checks DNS for a claimed domain outside any DB transaction, then stages it on the link
 * without activating org-wide SSO/SCIM routing until an admin approves the link.
 */
export async function verifyPortalDomain(
  ctx: EndpointContext,
  settings: ResolvedSsoSetup,
  link: SsoSetupLinkRow,
  domainInput: string,
): Promise<SsoDomain> {
  const sso = ssoRuntimeOf(ctx)
  if (!sso) throw setupError('SSO_SETUP_NOT_FOUND')
  const { organizationId, domain } = await validateBody(domainBody, {
    organizationId: link.organizationId,
    domain: domainInput,
  })
  const row = (await domainsOf(ctx.context, organizationId)).find((item) => item.domain === domain)
  if (!row) throw ssoError('SSO_NOT_FOUND')
  if (row.verifiedAt) return row
  const records = await publishedRecords(ctx, sso.settings, domain)
  if (!records.includes(recordValue(row.verificationToken)))
    throw ssoError('SSO_DOMAIN_NOT_VERIFIED')
  const owner = await verifiedOwner(ctx.context, domain)
  if (owner && records.includes(recordValue(owner.verificationToken)))
    throw ssoError('SSO_DOMAIN_TAKEN')
  await ctx.context.store.transaction(async (tx) => {
    const fresh = await assertLinkLive(tx, ctx.context, settings, link.id)
    const still = await tx.findOne<SsoDomain & Row>('ssoDomain', eq({ id: row.id }))
    if (!still) throw ssoError('SSO_NOT_FOUND')
    const current = fresh.pendingDomains ?? []
    const pendingDomains = current.includes(domain) ? current : [...current, domain]
    await tx.update(LINK_MODEL, eq({ id: fresh.id }), { pendingDomains })
  })
  return row
}

/**
 * Runs OIDC discovery and secret sealing outside DB writes, then atomically re-verifies the
 * link is still live before creating the disabled connection and appending its id.
 */
export async function createPortalConnection(
  ctx: EndpointContext,
  settings: ResolvedSsoSetup,
  link: SsoSetupLinkRow,
  rawBody: Row,
): Promise<SsoConnection> {
  const sso = ssoRuntimeOf(ctx)
  if (!sso) throw setupError('SSO_SETUP_NOT_FOUND')
  const fields = withoutEnabled(rawBody)
  checkIssuerHost(settings, fields.issuer)
  const body = await validateBody(createConnectionBody, {
    ...fields,
    organizationId: link.organizationId,
    enabled: false,
  })
  checkRoles(sso.settings, body)
  await checkIssuer(ctx.context, sso.cache, body.issuer)
  const values = await connectionColumns(ctx.context, body)
  const created = await ctx.context.store.transaction(async (tx) => {
    const fresh = await assertLinkLive(tx, ctx.context, settings, link.id)
    if (!(await tx.findOne('organization', eq({ id: body.organizationId }))))
      throw ssoError('SSO_NOT_FOUND')
    if (await tx.findOne('ssoConnection', eq({ providerId: body.providerId })))
      throw ssoError('SSO_PROVIDER_TAKEN')
    const count = await tx.count('ssoConnection', eq({ organizationId: body.organizationId }))
    if (count >= sso.settings.maximumConnections) throw ssoError('SSO_LIMIT_REACHED')
    const row = await tx.create<SsoConnectionRow & Row>('ssoConnection', {
      scopes: [],
      roleMapping: [],
      tokenAuth: null,
      trustUnverifiedEmail: false,
      groupsClaim: null,
      defaultRole: null,
      enabled: false,
      ...values,
    })
    if (!row) throw ssoError('SSO_NOT_FOUND')
    const connectionIds = [...fresh.connectionIds, row.id]
    await tx.update(LINK_MODEL, eq({ id: fresh.id }), { connectionIds })
    return row
  })
  await emitEvent(ctx, {
    type: 'sso.connection-created',
    userId: null,
    detail: { organizationId: body.organizationId, providerId: body.providerId },
  })
  return publicConnection(created)
}

/**
 * Runs OIDC discovery outside DB writes, then atomically re-verifies the link is live and
 * the connection is still disabled before writing the update.
 */
export async function updatePortalConnection(
  ctx: EndpointContext,
  settings: ResolvedSsoSetup,
  link: SsoSetupLinkRow,
  rawBody: Row,
): Promise<SsoConnection> {
  const sso = ssoRuntimeOf(ctx)
  if (!sso) throw setupError('SSO_SETUP_NOT_FOUND')
  const fields = withoutEnabled(rawBody)
  if (typeof fields.id !== 'string' || !link.connectionIds.includes(fields.id))
    throw setupError('SSO_SETUP_NOT_FOUND')
  const before = await ctx.context.store.findOne<SsoConnectionRow & Row>(
    'ssoConnection',
    eq({ id: fields.id, organizationId: link.organizationId }),
  )
  if (!before || before.enabled) throw setupError('SSO_SETUP_NOT_FOUND')
  checkIssuerHost(settings, fields.issuer)
  const { id, onlyIfDisabled: _flag, ...parsed } = await validateBody(updateConnectionBody, fields)
  checkRoles(sso.settings, parsed)
  const newIssuer = parsed.issuer !== undefined && parsed.issuer !== before.issuer
  if (newIssuer && parsed.issuer) await checkIssuer(ctx.context, sso.cache, parsed.issuer)
  const values = await connectionColumns(ctx.context, parsed)
  const { updated, previousIssuer } = await ctx.context.store.transaction(async (tx) => {
    const fresh = await assertLinkLive(tx, ctx.context, settings, link.id)
    if (!fresh.connectionIds.includes(id)) throw setupError('SSO_SETUP_NOT_FOUND')
    const current = await tx.findOne<SsoConnectionRow & Row>(
      'ssoConnection',
      eq({ id, organizationId: fresh.organizationId }),
    )
    if (!current || current.enabled) throw setupError('SSO_SETUP_NOT_FOUND')
    const row = await tx.update<SsoConnectionRow & Row>(
      'ssoConnection',
      eq({ id, enabled: false }),
      values,
    )
    if (!row) throw setupError('SSO_SETUP_NOT_FOUND')
    if (parsed.issuer !== undefined && parsed.issuer !== current.issuer)
      await tx.deleteMany('account', eq({ providerId: accountProviderId(current.id) }))
    return { updated: row, previousIssuer: current.issuer }
  })
  sso.cache.forget(previousIssuer)
  await emitEvent(ctx, {
    type: 'sso.connection-updated',
    userId: null,
    detail: { organizationId: updated.organizationId, providerId: updated.providerId },
  })
  return publicConnection(updated)
}

/** Atomically creates a suspended SCIM token and appends it to the link inside a transaction. */
export async function createPortalScimToken(
  ctx: EndpointContext,
  settings: ResolvedSsoSetup,
  link: SsoSetupLinkRow,
  name: string,
): Promise<CreatedScimToken> {
  if (!hasPlugin(ctx, 'scim')) throw setupError('SSO_SETUP_NOT_FOUND')
  const created = await ctx.context.store.transaction(async (tx) => {
    const fresh = await assertLinkLive(tx, ctx.context, settings, link.id)
    const token = await createSuspendedScimToken(ctx, fresh.organizationId, name, tx)
    if (!token) throw setupError('SSO_SETUP_NOT_FOUND')
    const scimTokens = [
      ...fresh.scimTokens,
      { id: token.scimToken.id, expiresAt: token.approvedExpiresAt },
    ]
    await tx.update(LINK_MODEL, eq({ id: fresh.id }), { scimTokens })
    return token
  })
  await emitEvent(ctx, {
    type: 'scim.token-created',
    userId: null,
    detail: { organizationId: link.organizationId, tokenId: created.scimToken.id },
  })
  return { token: created.token, scimToken: created.scimToken }
}

/** Atomically marks the link finished and seals its review snapshot digest. */
export async function finishPortalLink(
  ctx: EndpointContext,
  settings: ResolvedSsoSetup,
  link: SsoSetupLinkRow,
): Promise<void> {
  await ctx.context.store.transaction(async (tx) => {
    const fresh = await assertLinkLive(tx, ctx.context, settings, link.id)
    const snapshot = await linkDigest(tx, fresh)
    const now = ctx.context.now()
    await tx.update(LINK_MODEL, eq({ id: fresh.id }), {
      expiresAt: now,
      finishedAt: now,
      snapshot,
    })
  })
}
