import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { ownsEmail } from './access'
import { parseUser } from './input'
import { linkOf, userById } from './links'
import { applyPatch } from './patch'
import { scimJson, scimProblem, scimRun } from './protocol'
import { provision } from './provision'
import { listUsers, patchBase, toResource, userLocation } from './resource'
import type { ResolvedScim } from './settings'
import { authenticate } from './tokens'
import type { ScimTokenRow } from './types'
import { applyUser, type Managed, removeUser } from './users'

type Query = Record<string, string | string[]>
const anyBody: StandardSchemaV1<unknown> = z.unknown()
const anyQuery: StandardSchemaV1<Query> = z.record(
  z.string(),
  z.union([z.string(), z.array(z.string())]),
)

type Users = '/scim/v2/Users'
type User = '/scim/v2/Users/:id'
type Body = typeof anyBody

/** The SCIM 2.0 user routes (RFC 7644). Each answers in `application/scim+json`. */
export type ScimUserEndpoints = {
  readonly scimListUsers: Endpoint<Users, 'GET', undefined, typeof anyQuery, Response>
  readonly scimCreateUser: Endpoint<Users, 'POST', Body, undefined, Response>
  readonly scimGetUser: Endpoint<User, 'GET', undefined, undefined, Response>
  readonly scimReplaceUser: Endpoint<User, 'PUT', Body, undefined, Response>
  readonly scimPatchUser: Endpoint<User, 'PATCH', Body, undefined, Response>
  readonly scimDeleteUser: Endpoint<User, 'DELETE', undefined, undefined, Response>
}

/**
 * The user in the path, only when the token's organization manages it. Any other user
 * looks the same as a missing one.
 * @throws AuthwardError SCIM_NOT_FOUND
 */
async function managed(ctx: EndpointContext, token: ScimTokenRow): Promise<Managed> {
  const id = ctx.params.id ?? ''
  const link = await linkOf(ctx.context, token.organizationId, id)
  const user = link ? await userById(ctx.context, link.userId) : null
  if (!link || !user) throw scimProblem('SCIM_NOT_FOUND', 'No such user.')
  const owned = await ownsEmail(ctx.context, token.organizationId, user.email)
  return { link, user, owned }
}

/** Runs a route for one managed user. */
function forUser(
  handler: (ctx: EndpointContext, token: ScimTokenRow, item: Managed) => Promise<Response>,
) {
  return (ctx: EndpointContext): Promise<Response> =>
    scimRun(ctx, async () => {
      const token = await authenticate(ctx)
      return handler(ctx, token, await managed(ctx, token))
    })
}

/** The SCIM user routes. Callers authenticate with an organization's SCIM token. */
export function scimUserEndpoints(settings: ResolvedScim): ScimUserEndpoints {
  const users = '/scim/v2/Users' as const
  const user = '/scim/v2/Users/:id' as const
  return {
    scimListUsers: createEndpoint(users, { method: 'GET', query: anyQuery }, (ctx) =>
      scimRun(ctx, async () => {
        const token = await authenticate(ctx)
        return scimJson(await listUsers(ctx, token.organizationId, ctx.query))
      }),
    ),
    scimCreateUser: createEndpoint(users, { method: 'POST', body: anyBody }, (ctx) =>
      scimRun(ctx, async () => {
        const token = await authenticate(ctx)
        const created = await provision(ctx, settings, token, parseUser(ctx.body))
        return scimJson(toResource(ctx, created), 201, userLocation(ctx, created.user.id))
      }),
    ),
    scimGetUser: createEndpoint(
      user,
      { method: 'GET' },
      forUser(async (ctx, _token, item) => scimJson(toResource(ctx, item))),
    ),
    scimReplaceUser: createEndpoint(
      user,
      { method: 'PUT', body: anyBody },
      forUser(async (ctx, _token, item) => {
        const next = parseUser(ctx.body, item.link.active)
        return scimJson(toResource(ctx, await applyUser(ctx, settings, item, next)))
      }),
    ),
    scimPatchUser: createEndpoint(
      user,
      { method: 'PATCH', body: anyBody },
      forUser(async (ctx, _token, item) => {
        const next = parseUser(applyPatch(patchBase(item), ctx.body))
        return scimJson(toResource(ctx, await applyUser(ctx, settings, item, next)))
      }),
    ),
    scimDeleteUser: createEndpoint(
      user,
      { method: 'DELETE' },
      forUser(async (ctx, _token, item) => {
        await removeUser(ctx, settings, item)
        return scimJson(null)
      }),
    ),
  }
}
