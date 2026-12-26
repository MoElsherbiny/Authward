import {
  AuthwardError,
  createEndpoint,
  type EmitContext,
  type EndpointContext,
  emitEvent,
} from '@authward/core'
import type { Get, Post, Status } from './endpoint-types'
import { orgError } from './errors'
import { holdsRelation } from './relations'
import { findOrganization } from './rows'
import {
  type CheckRelationBody,
  type CheckRelationForBody,
  checkRelationBody,
  checkRelationForBody,
  type ListRelationsQuery,
  listRelationsQuery,
  type RelationTuple,
  relationTuple,
} from './schemas-more'
import { eq, findMember, memberAccess, type ResolvedOrganization } from './service'

type Row = Record<string, unknown>

/** A stored relation. */
export interface Relationship extends Required<RelationTuple> {
  readonly id: string
  readonly createdAt: Date
}

/** The relation endpoints. Only `checkRelation` is open over HTTP; the rest are server only. */
export type RelationEndpoints = {
  readonly grantRelation: Post<'/organization/relation/grant', RelationTuple, Relationship, true>
  readonly revokeRelation: Post<'/organization/relation/revoke', RelationTuple, Status, true>
  readonly listRelations: Get<
    '/organization/relation/list',
    ListRelationsQuery,
    Relationship[],
    true
  >
  readonly checkRelation: Post<
    '/organization/check-relation',
    CheckRelationBody,
    { success: boolean }
  >
  readonly checkRelationFor: Post<
    '/organization/relation/check',
    CheckRelationForBody,
    { success: boolean },
    true
  >
}

const tupleWhere = (tuple: RelationTuple) =>
  eq({
    organizationId: tuple.organizationId,
    objectType: tuple.objectType,
    objectId: tuple.objectId,
    relation: tuple.relation,
    subjectType: tuple.subjectType ?? 'user',
    subjectId: tuple.subjectId,
  })

/** The subject must be a member, or a team, of the same organization. */
async function checkSubject(ctx: EndpointContext, tuple: RelationTuple): Promise<void> {
  const { organizationId, subjectId } = tuple
  if (!(await findOrganization(ctx.context, { id: organizationId })))
    throw orgError('ORGANIZATION_NOT_FOUND')
  const found =
    (tuple.subjectType ?? 'user') === 'team'
      ? await ctx.context.store.findOne('team', eq({ id: subjectId, organizationId }))
      : await findMember(ctx.context, organizationId, subjectId)
  if (!found) throw orgError(tuple.subjectType === 'team' ? 'TEAM_NOT_FOUND' : 'MEMBER_NOT_FOUND')
}

/** Relation changes come from your server, so the event has no actor. */
function relationEvent(ctx: EmitContext, type: string, tuple: RelationTuple): Promise<void> {
  const { organizationId, objectType, objectId, relation, subjectId } = tuple
  return emitEvent(ctx, {
    type: `organization.${type}`,
    userId: tuple.subjectType === 'team' ? null : subjectId,
    detail: {
      organizationId,
      objectType,
      objectId,
      relation,
      subjectType: tuple.subjectType ?? 'user',
      subjectId,
    },
  })
}

/** Builds {@link RelationEndpoints}. */
export function relationEndpoints(settings: ResolvedOrganization): RelationEndpoints {
  /** Server only: gives a member a relation on a resource. */
  const grantRelation: RelationEndpoints['grantRelation'] = createEndpoint(
    '/organization/relation/grant',
    { method: 'POST', body: relationTuple, serverOnly: true },
    async (ctx): Promise<Relationship> => {
      await checkSubject(ctx, ctx.body)
      const where = tupleWhere(ctx.body)
      const existing = await ctx.context.store.findOne<Relationship & Row>('relationship', where)
      if (existing) return existing
      const data = Object.fromEntries(where.map(({ field, value }) => [field, value]))
      const created = await ctx.context.store.create<Relationship & Row>('relationship', data)
      if (!created) throw new AuthwardError('FORBIDDEN')
      await relationEvent(ctx, 'relation-granted', ctx.body)
      return created
    },
  )

  /** Server only: takes a relation away. */
  const revokeRelation: RelationEndpoints['revokeRelation'] = createEndpoint(
    '/organization/relation/revoke',
    { method: 'POST', body: relationTuple, serverOnly: true },
    async (ctx): Promise<Status> => {
      const removed = await ctx.context.store.deleteMany('relationship', tupleWhere(ctx.body))
      if (removed > 0) await relationEvent(ctx, 'relation-revoked', ctx.body)
      return { status: removed > 0 }
    },
  )

  /** Server only: lists the relations on a resource or held by a member. */
  const listRelations: RelationEndpoints['listRelations'] = createEndpoint(
    '/organization/relation/list',
    { method: 'GET', query: listRelationsQuery, serverOnly: true },
    (ctx): Promise<Relationship[]> => {
      const filters = Object.fromEntries(
        Object.entries(ctx.query).filter(([, value]) => value !== undefined),
      )
      return ctx.context.store.findMany<Relationship & Row>('relationship', {
        where: eq(filters),
        limit: 1000,
      })
    },
  )

  /** Checks whether the signed-in member holds a relation on a resource. */
  const checkRelation: RelationEndpoints['checkRelation'] = createEndpoint(
    '/organization/check-relation',
    { method: 'POST', allowImpersonation: true, body: checkRelationBody },
    async (ctx): Promise<{ success: boolean }> => {
      const { organization, user } = await memberAccess(ctx, ctx.body.organizationId)
      const check = { ...ctx.body, organizationId: organization.id, userId: user.id }
      return { success: await holdsRelation(ctx.context, settings.relations, check) }
    },
  )

  /** Server only: checks whether a given member holds a relation on a resource. */
  const checkRelationFor: RelationEndpoints['checkRelationFor'] = createEndpoint(
    '/organization/relation/check',
    { method: 'POST', body: checkRelationForBody, serverOnly: true },
    async (ctx): Promise<{ success: boolean }> => {
      const member = await findMember(ctx.context, ctx.body.organizationId, ctx.body.userId)
      if (!member) return { success: false }
      return { success: await holdsRelation(ctx.context, settings.relations, ctx.body) }
    },
  )

  return { grantRelation, revokeRelation, listRelations, checkRelation, checkRelationFor }
}
