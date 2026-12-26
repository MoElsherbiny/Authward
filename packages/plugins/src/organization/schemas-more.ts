import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'
import type { PageInput } from '../shared/page'
import { id, type Loose, noControlChars, paging, role } from './schemas'

const orgId = { organizationId: id.optional() }
const word = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, digits, dashes and underscores.')

/** Body for `POST /organization/invite-member`. */
export interface InviteMemberBody {
  readonly organizationId?: string | undefined
  readonly email: string
  readonly role: string
  /** Adds the person to this team when they accept. */
  readonly teamId?: string | undefined
  /** Sends a pending invitation again with a new expiry. */
  readonly resend?: boolean | undefined
}

/** Body for routes that act on one invitation. */
export interface InvitationIdBody {
  readonly invitationId: string
}

/** Query for `GET /organization/get-invitation`. */
export interface InvitationIdQuery {
  readonly invitationId: string
}

/** Query for routes that list one organization's rows, the open one when left out. */
export interface OrganizationIdQuery {
  readonly organizationId?: string | undefined
}

/** Body for `POST /organization/create-team`. */
export interface CreateTeamBody {
  readonly organizationId?: string | undefined
  readonly name: string
}

/** Body for `POST /organization/update-team`. */
export interface UpdateTeamBody {
  readonly teamId: string
  readonly name: string
}

/** Body for routes that act on one team. */
export interface TeamIdBody {
  readonly teamId: string
}

/** Query for `GET /organization/list-invitations`. */
export interface ListInvitationsQuery extends PageInput {
  readonly organizationId?: string | undefined
  /** Only invitations in this state. */
  readonly status?: 'pending' | 'accepted' | 'rejected' | 'canceled' | undefined
}

/** Query for `GET /organization/list-team-members`. */
export interface TeamIdQuery extends PageInput {
  readonly teamId: string
}

/** Body for `POST /organization/add-team-member`. */
export interface AddTeamMemberBody {
  readonly teamId: string
  readonly userId: string
  /** Default `member`. A `lead` can add and remove members of their own team. */
  readonly role?: string | undefined
}

/** Body for `POST /organization/remove-team-member`. */
export interface RemoveTeamMemberBody {
  readonly teamId: string
  readonly userId: string
}

/** Body for `POST /organization/set-active-team`. `null` closes the open team. */
export interface SetActiveTeamBody {
  readonly teamId: string | null
}

/** Body for `POST /organization/create-role`. */
export interface CreateRoleBody {
  readonly organizationId?: string | undefined
  readonly role: string
  /** What the role may do, such as `{ project: ['create', 'update'] }`. */
  readonly permission: Readonly<Record<string, readonly string[]>>
}

/** Body for `POST /organization/update-role`: the role's new permissions, all of them. */
export type UpdateRoleBody = CreateRoleBody

/** Body for `POST /organization/delete-role`. */
export interface DeleteRoleBody {
  readonly organizationId?: string | undefined
  readonly role: string
}

/** Who and what one relation links, such as user `u1` is `editor` of document `d1`. */
export interface RelationTuple {
  readonly organizationId: string
  readonly objectType: string
  readonly objectId: string
  readonly relation: string
  /** `user` or `team`. Default `user`. */
  readonly subjectType?: 'user' | 'team' | undefined
  readonly subjectId: string
}

/** Query for `auth.api.listRelations`, server only. */
export interface ListRelationsQuery {
  readonly organizationId: string
  readonly objectType?: string | undefined
  readonly objectId?: string | undefined
  readonly subjectId?: string | undefined
}

/** Body for `POST /organization/check-relation`: does the signed-in user hold this relation? */
export interface CheckRelationBody {
  readonly organizationId?: string | undefined
  readonly objectType: string
  readonly objectId: string
  readonly relation: string
}

/** Body for `auth.api.checkRelationFor`, server only: does this user hold this relation? */
export interface CheckRelationForBody extends CheckRelationBody {
  readonly organizationId: string
  readonly userId: string
}

/** The `relationship` table keeps both ids in one unique key, which databases limit in size. */
const relatedId = z.string().min(1).max(128)
const objectFields = { objectType: word, objectId: relatedId, relation: word }

export const inviteMemberBody: StandardSchemaV1<InviteMemberBody> = z.object({
  ...orgId,
  email: z.string().trim().toLowerCase().email().max(320),
  role,
  teamId: id.optional(),
  resend: z.boolean().optional(),
})
export const invitationIdBody: StandardSchemaV1<InvitationIdBody> = z.object({ invitationId: id })
export const invitationIdQuery: StandardSchemaV1<
  Loose<InvitationIdQuery>,
  InvitationIdQuery
> = z.object({ invitationId: id })
export const organizationIdQuery: StandardSchemaV1<
  Loose<OrganizationIdQuery>,
  OrganizationIdQuery
> = z.object(orgId)
const teamName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(noControlChars, 'Control characters are not allowed.')
export const createTeamBody: StandardSchemaV1<CreateTeamBody> = z.object({
  ...orgId,
  name: teamName,
})
export const updateTeamBody: StandardSchemaV1<UpdateTeamBody> = z.object({
  teamId: id,
  name: teamName,
})
export const teamIdBody: StandardSchemaV1<TeamIdBody> = z.object({ teamId: id })
export const teamIdQuery: StandardSchemaV1<Loose<TeamIdQuery>, TeamIdQuery> = z.object({
  teamId: id,
  ...paging,
})
export const listInvitationsQuery: StandardSchemaV1<
  Loose<ListInvitationsQuery>,
  ListInvitationsQuery
> = z.object({
  ...orgId,
  ...paging,
  status: z.enum(['pending', 'accepted', 'rejected', 'canceled']).optional(),
})
export const addTeamMemberBody: StandardSchemaV1<AddTeamMemberBody> = z.object({
  teamId: id,
  userId: id,
  role: word.optional(),
})
export const removeTeamMemberBody: StandardSchemaV1<RemoveTeamMemberBody> = z.object({
  teamId: id,
  userId: id,
})
export const setActiveTeamBody: StandardSchemaV1<SetActiveTeamBody> = z.object({
  teamId: id.nullable(),
})
export const createRoleBody: StandardSchemaV1<CreateRoleBody> = z.object({
  ...orgId,
  role: word,
  permission: z.record(word, z.array(word).max(50)),
})
export const deleteRoleBody: StandardSchemaV1<DeleteRoleBody> = z.object({ ...orgId, role: word })
export const relationTuple: StandardSchemaV1<RelationTuple> = z.object({
  organizationId: id,
  ...objectFields,
  subjectType: z.enum(['user', 'team']).optional(),
  subjectId: relatedId,
})
export const listRelationsQuery: StandardSchemaV1<
  Loose<ListRelationsQuery>,
  ListRelationsQuery
> = z.object({
  organizationId: id,
  objectType: word.optional(),
  objectId: id.optional(),
  subjectId: id.optional(),
})
export const checkRelationBody: StandardSchemaV1<CheckRelationBody> = z.object({
  ...orgId,
  ...objectFields,
})
export const checkRelationForBody: StandardSchemaV1<CheckRelationForBody> = z.object({
  organizationId: id,
  userId: id,
  ...objectFields,
})
