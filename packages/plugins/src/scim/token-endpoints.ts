import {
  type AuthPlugin,
  AuthwardError,
  createEndpoint,
  type DataStore,
  type EndpointContext,
  emitEvent,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import type { Get, Post, Status } from '../shared/endpoint-types'
import { eq } from '../shared/endpoint-types'
import { scimSetupError } from './errors'
import type { ResolvedScim } from './settings'
import { newToken, publicToken, TOKEN_MODEL, tokensOf } from './tokens'
import type { ScimToken, ScimTokenRow } from './types'

const id = z.string().min(1).max(255)

/** Body for {@link ScimTokenEndpoints.createScimToken}. */
export interface CreateScimTokenBody {
  readonly organizationId: string
  readonly name: string
}
const createBody: StandardSchemaV1<CreateScimTokenBody> = z.object({
  organizationId: id,
  name: z.string().trim().min(1).max(100),
})

/** Body for {@link ScimTokenEndpoints.deleteScimToken}. */
export interface ScimTokenIdBody {
  readonly organizationId: string
  readonly id: string
}
const tokenIdBody: StandardSchemaV1<ScimTokenIdBody> = z.object({ organizationId: id, id })

/** Query for {@link ScimTokenEndpoints.listScimTokens}. */
export interface ScimOrganizationQuery {
  readonly organizationId: string
}
const organizationQuery: StandardSchemaV1<ScimOrganizationQuery> = z.object({ organizationId: id })

/** A new token. `token` is shown once and never stored. */
export interface CreatedScimToken {
  readonly token: string
  readonly scimToken: ScimToken
}

/** The token routes. Server only: call them from your admin screens. */
export type ScimTokenEndpoints = {
  readonly createScimToken: Post<'/scim/tokens', CreateScimTokenBody, CreatedScimToken, true>
  readonly listScimTokens: Get<'/scim/tokens', ScimOrganizationQuery, ScimToken[], true>
  readonly deleteScimToken: Post<'/scim/tokens/delete', ScimTokenIdBody, Status, true>
}

type Row = Record<string, unknown>

const scimSettingsByPlugin = new WeakMap<AuthPlugin, ResolvedScim>()

/** Registers a SCIM plugin instance's resolved settings for sibling plugins like `sso-setup`. */
export function registerScimSettings(plugin: AuthPlugin, settings: ResolvedScim): void {
  scimSettingsByPlugin.set(plugin, settings)
}

async function createTokenRow(
  ctx: EndpointContext,
  settings: ResolvedScim,
  organizationId: string,
  name: string,
  expiresAt: Date,
  store: DataStore = ctx.context.store,
  emit = true,
): Promise<CreatedScimToken> {
  if (!(await store.findOne('organization', eq({ id: organizationId }))))
    throw scimSetupError('SCIM_ORGANIZATION_NOT_FOUND')
  const count = await store.count(TOKEN_MODEL, eq({ organizationId }))
  if (count >= settings.maximumTokens) throw scimSetupError('SCIM_LIMIT_REACHED')
  const made = await newToken()
  const row = await store.create<ScimTokenRow & Row>(TOKEN_MODEL, {
    organizationId,
    name,
    tokenHash: made.tokenHash,
    start: made.start,
    expiresAt,
    lastUsedAt: null,
  })
  if (!row) throw new AuthwardError('FORBIDDEN')
  if (emit)
    await emitEvent(ctx, {
      type: 'scim.token-created',
      userId: null,
      detail: { organizationId, tokenId: row.id },
    })
  return { token: made.token, scimToken: publicToken(row) }
}

/**
 * Creates a SCIM token already expired (`expiresAt = epoch 0`) in a single write so there is
 * never a live-token window before admin approval. Returns the intended approval expiry separately.
 */
export async function createSuspendedScimToken(
  ctx: EndpointContext,
  organizationId: string,
  name: string,
  store: DataStore = ctx.context.store,
): Promise<(CreatedScimToken & { readonly approvedExpiresAt: Date }) | null> {
  const plugin = ctx.context.resolved.plugins.find((item) => item.id === 'scim')
  const settings = plugin ? scimSettingsByPlugin.get(plugin) : undefined
  if (!settings) return null
  const validated = await createBody['~standard'].validate({ organizationId, name })
  if (validated.issues !== undefined)
    throw new AuthwardError('VALIDATION_ERROR', { message: 'Invalid SCIM token name.' })
  const approvedExpiresAt = new Date(ctx.context.now().getTime() + settings.tokenLifetime * 1000)
  const created = await createTokenRow(
    ctx,
    settings,
    validated.value.organizationId,
    validated.value.name,
    new Date(0),
    store,
    store === ctx.context.store,
  )
  return {
    token: created.token,
    scimToken: { ...created.scimToken, expiresAt: approvedExpiresAt },
    approvedExpiresAt,
  }
}

/** The SCIM token routes. */
export function scimTokenEndpoints(settings: ResolvedScim): ScimTokenEndpoints {
  return {
    /** Server only: makes a SCIM token for an identity provider. The token is shown once. */
    createScimToken: createEndpoint(
      '/scim/tokens',
      { method: 'POST', body: createBody, serverOnly: true },
      (ctx): Promise<CreatedScimToken> =>
        createTokenRow(
          ctx,
          settings,
          ctx.body.organizationId,
          ctx.body.name,
          new Date(ctx.context.now().getTime() + settings.tokenLifetime * 1000),
        ),
    ),
    /** Server only: lists an organization's SCIM tokens, without secrets. */
    listScimTokens: createEndpoint(
      '/scim/tokens',
      { method: 'GET', query: organizationQuery, serverOnly: true },
      async (ctx): Promise<ScimToken[]> =>
        (await tokensOf(ctx.context, ctx.query.organizationId)).map(publicToken),
    ),
    /** Server only: deletes a SCIM token. */
    deleteScimToken: createEndpoint(
      '/scim/tokens/delete',
      { method: 'POST', body: tokenIdBody, serverOnly: true },
      async (ctx): Promise<Status> => {
        const { organizationId, id: tokenId } = ctx.body
        const row = await ctx.context.store.findOne<ScimTokenRow & Row>(
          TOKEN_MODEL,
          eq({ id: tokenId }),
        )
        if (!row || row.organizationId !== organizationId)
          throw scimSetupError('SCIM_TOKEN_NOT_FOUND')
        await ctx.context.store.delete(TOKEN_MODEL, eq({ id: tokenId }))
        await emitEvent(ctx, {
          type: 'scim.token-deleted',
          userId: null,
          detail: { organizationId, tokenId },
        })
        return { status: true }
      },
    ),
  }
}
