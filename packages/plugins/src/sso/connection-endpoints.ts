import { type AuthContext, createEndpoint, emitEvent, seal } from '@authward/core'
import type { Get, Post, Status } from '../shared/endpoint-types'
import { ssoError } from './errors'
import { accountProviderId, type DiscoveryCache, SECRET_PURPOSE } from './provider'
import { roleRules } from './role-rules'
import {
  connectionByProvider,
  connectionsOf,
  eq,
  findConnection,
  organizationExists,
  publicConnection,
} from './rows'
import {
  type ConnectionIdBody,
  type CreateConnectionBody,
  connectionIdBody,
  createConnectionBody,
  type OrganizationQuery,
  organizationQuery,
  type UpdateConnectionBody,
  updateConnectionBody,
} from './schemas'
import type { ResolvedSso } from './settings'
import type { SsoConnection, SsoConnectionRow } from './types'

/** The connection routes. Server only: call them from your admin screens. */
export type SsoConnectionEndpoints = {
  readonly createSsoConnection: Post<'/sso/connections', CreateConnectionBody, SsoConnection, true>
  readonly updateSsoConnection: Post<
    '/sso/connections/update',
    UpdateConnectionBody,
    SsoConnection,
    true
  >
  readonly listSsoConnections: Get<'/sso/connections', OrganizationQuery, SsoConnection[], true>
  readonly deleteSsoConnection: Post<'/sso/connections/delete', ConnectionIdBody, Status, true>
}

type Row = Record<string, unknown>
type Fields = Partial<Omit<UpdateConnectionBody, 'id' | 'onlyIfDisabled'>>

export function checkRoles(settings: ResolvedSso, fields: Fields): void {
  const mapped = roleRules(fields.roleMapping ?? []).map(({ role }) => role)
  const roles = [...mapped, fields.defaultRole ?? null]
  for (const role of roles)
    if (role !== null && !settings.assignableRoles.has(role)) throw ssoError('SSO_INVALID_ROLE')
}

/** Reads the issuer's discovery document now, so a typo fails here and not at sign-in. */
export async function checkIssuer(
  context: AuthContext,
  cache: DiscoveryCache,
  issuer: string,
): Promise<void> {
  cache.forget(issuer)
  try {
    await cache.get(context.resolved.fetch, issuer, context.now().getTime())
  } catch {
    throw ssoError('SSO_ISSUER_INVALID')
  }
}

/** The columns to write. A secret is sealed; `null` removes it. */
export async function connectionColumns(context: AuthContext, fields: Fields): Promise<Row> {
  const { clientSecret, ...rest } = fields
  const out: Row = {}
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) out[key] = value
  if (fields.roleMapping) out.roleMapping = roleRules(fields.roleMapping)
  if (clientSecret === null) out.clientSecret = null
  if (typeof clientSecret === 'string')
    out.clientSecret = await seal(context, SECRET_PURPOSE, clientSecret)
  return out
}

/** Drops every account link to the connection. Users keep their other ways in. */
async function forgetAccounts(context: AuthContext, row: SsoConnectionRow): Promise<void> {
  await context.store.deleteMany('account', eq({ providerId: accountProviderId(row.id) }))
}

/** Builds {@link SsoConnectionEndpoints}. */
export function ssoConnectionEndpoints(
  settings: ResolvedSso,
  cache: DiscoveryCache,
): SsoConnectionEndpoints {
  /** Server only: adds an enterprise OpenID Connect connection. */
  const createSsoConnection: SsoConnectionEndpoints['createSsoConnection'] = createEndpoint(
    '/sso/connections',
    { method: 'POST', body: createConnectionBody, serverOnly: true },
    async (ctx) => {
      const { context, body } = ctx
      checkRoles(settings, body)
      if (!(await organizationExists(context, body.organizationId))) throw ssoError('SSO_NOT_FOUND')
      if (await connectionByProvider(context, body.providerId)) throw ssoError('SSO_PROVIDER_TAKEN')
      const existing = await connectionsOf(context, body.organizationId)
      if (existing.length >= settings.maximumConnections) throw ssoError('SSO_LIMIT_REACHED')
      await checkIssuer(context, cache, body.issuer)
      const values = await connectionColumns(context, body)
      const created = await context.store.create<SsoConnectionRow & Row>('ssoConnection', {
        scopes: [],
        roleMapping: [],
        tokenAuth: null,
        trustUnverifiedEmail: false,
        groupsClaim: null,
        defaultRole: null,
        enabled: true,
        ...values,
      })
      if (!created) throw ssoError('SSO_NOT_FOUND')
      await emitEvent(ctx, {
        type: 'sso.connection-created',
        userId: null,
        detail: { organizationId: body.organizationId, providerId: body.providerId },
      })
      return publicConnection(created)
    },
  )

  /** Server only: updates an enterprise OpenID Connect connection. */
  const updateSsoConnection: SsoConnectionEndpoints['updateSsoConnection'] = createEndpoint(
    '/sso/connections/update',
    { method: 'POST', body: updateConnectionBody, serverOnly: true },
    async (ctx) => {
      const { context } = ctx
      const { id, onlyIfDisabled, ...fields } = ctx.body
      checkRoles(settings, fields)
      const row = await findConnection(context, id)
      if (!row) throw ssoError('SSO_NOT_FOUND')
      const newIssuer = fields.issuer !== undefined && fields.issuer !== row.issuer
      if (newIssuer && fields.issuer) await checkIssuer(context, cache, fields.issuer)
      const values = await connectionColumns(context, fields)
      const updated = await context.store.update<SsoConnectionRow & Row>(
        'ssoConnection',
        eq({ id, ...(onlyIfDisabled ? { enabled: false } : {}) }),
        values,
      )
      if (!updated) throw ssoError('SSO_NOT_FOUND')
      cache.forget(row.issuer)
      // A new issuer is a new namespace of user ids: old links must not carry over.
      if (newIssuer) await forgetAccounts(context, row)
      await emitEvent(ctx, {
        type: 'sso.connection-updated',
        userId: null,
        detail: { organizationId: row.organizationId, providerId: row.providerId },
      })
      return publicConnection(updated)
    },
  )

  /** Server only: lists enterprise OpenID Connect connections. */
  const listSsoConnections: SsoConnectionEndpoints['listSsoConnections'] = createEndpoint(
    '/sso/connections',
    { method: 'GET', query: organizationQuery, serverOnly: true },
    async (ctx): Promise<SsoConnection[]> =>
      (await connectionsOf(ctx.context, ctx.query.organizationId)).map(publicConnection),
  )

  /** Server only: deletes an enterprise OpenID Connect connection. */
  const deleteSsoConnection: SsoConnectionEndpoints['deleteSsoConnection'] = createEndpoint(
    '/sso/connections/delete',
    { method: 'POST', body: connectionIdBody, serverOnly: true },
    async (ctx) => {
      const row = await findConnection(ctx.context, ctx.body.id)
      if (!row) return { status: false }
      await ctx.context.store.deleteMany('ssoConnection', eq({ id: row.id }))
      await forgetAccounts(ctx.context, row)
      cache.forget(row.issuer)
      await emitEvent(ctx, {
        type: 'sso.connection-deleted',
        userId: null,
        detail: { organizationId: row.organizationId, providerId: row.providerId },
      })
      return { status: true }
    },
  )

  return { createSsoConnection, updateSsoConnection, listSsoConnections, deleteSsoConnection }
}
