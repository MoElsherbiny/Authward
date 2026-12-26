import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { parseGroup } from './group-input'
import { readGroupPatch } from './group-patch'
import { groupLocation, listGroups, skipsMembers, toGroup } from './group-resource'
import { createGroup, deleteGroup, updateGroup } from './group-service'
import { groupOf, memberIdsOf } from './groups'
import { scimJson, scimProblem, scimRun } from './protocol'
import type { ResolvedScim } from './settings'
import { authenticate } from './tokens'
import type { ScimGroupRow } from './types'

type Query = Record<string, string | string[]>
const anyBody: StandardSchemaV1<unknown> = z.unknown()
const anyQuery: StandardSchemaV1<Query> = z.record(
  z.string(),
  z.union([z.string(), z.array(z.string())]),
)

type Groups = '/scim/v2/Groups'
type Group = '/scim/v2/Groups/:id'
type Body = typeof anyBody
type Q = typeof anyQuery

/** The SCIM 2.0 group routes. A group's name can set its members' organization role. */
export type ScimGroupEndpoints = {
  readonly scimListGroups: Endpoint<Groups, 'GET', undefined, Q, Response>
  readonly scimCreateGroup: Endpoint<Groups, 'POST', Body, undefined, Response>
  readonly scimGetGroup: Endpoint<Group, 'GET', undefined, Q, Response>
  readonly scimReplaceGroup: Endpoint<Group, 'PUT', Body, undefined, Response>
  readonly scimPatchGroup: Endpoint<Group, 'PATCH', Body, undefined, Response>
  readonly scimDeleteGroup: Endpoint<Group, 'DELETE', undefined, undefined, Response>
}

/** Runs a route for one of the token's organization's groups. Others look missing. */
function forGroup(handler: (ctx: EndpointContext, group: ScimGroupRow) => Promise<Response>) {
  return (ctx: EndpointContext): Promise<Response> =>
    scimRun(ctx, async () => {
      const token = await authenticate(ctx)
      const group = await groupOf(ctx, token.organizationId, ctx.params.id ?? '')
      if (!group) throw scimProblem('SCIM_NOT_FOUND', 'No such group.')
      return handler(ctx, group)
    })
}

/** The SCIM group routes. Callers authenticate with an organization's SCIM token. */
export function scimGroupEndpoints(settings: ResolvedScim): ScimGroupEndpoints {
  const groups = '/scim/v2/Groups' as const
  const group = '/scim/v2/Groups/:id' as const
  const answer = (ctx: EndpointContext, result: { group: ScimGroupRow; members: string[] }) =>
    scimJson(toGroup(ctx, result.group, result.members))
  return {
    scimListGroups: createEndpoint(groups, { method: 'GET', query: anyQuery }, (ctx) =>
      scimRun(ctx, async () => {
        const token = await authenticate(ctx)
        return scimJson(await listGroups(ctx, token.organizationId, ctx.query))
      }),
    ),
    scimCreateGroup: createEndpoint(groups, { method: 'POST', body: anyBody }, (ctx) =>
      scimRun(ctx, async () => {
        const token = await authenticate(ctx)
        const made = await createGroup(ctx, settings, token.organizationId, parseGroup(ctx.body))
        return scimJson(
          toGroup(ctx, made.group, made.members),
          201,
          groupLocation(ctx, made.group.id),
        )
      }),
    ),
    scimGetGroup: createEndpoint(
      group,
      { method: 'GET', query: anyQuery },
      forGroup(async (ctx, row) => {
        const members = skipsMembers(ctx.query) ? null : await memberIdsOf(ctx, row.id)
        return scimJson(toGroup(ctx, row, members))
      }),
    ),
    scimReplaceGroup: createEndpoint(
      group,
      { method: 'PUT', body: anyBody },
      forGroup(async (ctx, row) => {
        const input = parseGroup(ctx.body)
        const change = { ...input, add: [], remove: [], removeAll: false }
        return answer(ctx, await updateGroup(ctx, settings, row, change))
      }),
    ),
    scimPatchGroup: createEndpoint(
      group,
      { method: 'PATCH', body: anyBody },
      forGroup(async (ctx, row) =>
        answer(ctx, await updateGroup(ctx, settings, row, readGroupPatch(ctx.body))),
      ),
    ),
    scimDeleteGroup: createEndpoint(
      group,
      { method: 'DELETE' },
      forGroup(async (ctx, row) => {
        await deleteGroup(ctx, settings, row)
        return scimJson(null)
      }),
    ),
  }
}
