import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'
import type { Loose } from '../shared/endpoint-types'
import type { PageInput } from '../shared/page'
import type { OrganizationSettings } from './types'

export type { Loose } from '../shared/endpoint-types'

export const noControlChars = (value: string): boolean =>
  [...value].every((ch) => {
    const code = ch.charCodeAt(0)
    return code >= 0x20 && code !== 0x7f
  })

export const id: z.ZodString = z.string().min(1).max(255)
const orgId = { organizationId: id.optional() }
const name = z.string().trim().min(1).max(100).refine(noControlChars, 'No control characters.')
/** Lowercase letters, digits and single dashes, 2 to 48 characters. */
export const slug: z.ZodString = z
  .string()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and dashes.')
const logo = z
  .string()
  .max(2048)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Use an http or https link.')
const metadata = z
  .record(z.string(), z.unknown())
  .refine((value) => JSON.stringify(value).length <= 8192, 'Keep metadata under 8 KB.')
const settings = z.object({
  requireTwoFactor: z.boolean().optional(),
  ipAllowList: z.array(z.string().min(2).max(64)).max(100).optional(),
  maxSessionAge: z.number().int().min(60).optional(),
  requireSso: z.boolean().optional(),
})
/** One role name or a comma-separated list. */
export const role: z.ZodString = z.string().trim().min(1).max(200)

/** Body for `POST /organization/create`. */
export interface CreateOrganizationBody {
  readonly name: string
  readonly slug: string
  readonly logo?: string | undefined
  readonly metadata?: Record<string, unknown> | undefined
  /** Leave the session's open organization as it is. By default the new one opens. */
  readonly keepCurrentActive?: boolean | undefined
}

/** Body for `POST /organization/update`. */
export interface UpdateOrganizationBody {
  readonly organizationId?: string | undefined
  readonly data: {
    readonly name?: string | undefined
    readonly slug?: string | undefined
    readonly logo?: string | null | undefined
    readonly metadata?: Record<string, unknown> | undefined
    readonly settings?: OrganizationSettings | undefined
  }
}

/** Body for routes that act on one organization, the open one when left out. */
export interface OrganizationIdBody {
  readonly organizationId?: string | undefined
}

/** Body for `POST /organization/delete`. The id is required so nothing is deleted by accident. */
export interface DeleteOrganizationBody {
  readonly organizationId: string
}

/** Body for `POST /organization/set-active`. `null` closes the open organization. */
export interface SetActiveBody {
  readonly organizationId?: string | null | undefined
  readonly organizationSlug?: string | undefined
}

/** Body for `POST /organization/check-slug`. */
export interface CheckSlugBody {
  readonly slug: string
}

/** Query for `GET /organization/get-full-organization`. */
export interface FullOrganizationQuery {
  readonly organizationId?: string | undefined
  readonly organizationSlug?: string | undefined
}

/** Body for `auth.api.setOrganizationSettings`, server only. */
export interface ServerSettingsBody {
  readonly organizationId: string
  readonly settings?: OrganizationSettings | undefined
  /** A domain such as `acme.com`, or `null` to turn auto-join off. */
  readonly autoJoinDomain?: string | null | undefined
}

/** Query for `GET /organization/list-members`. */
export interface ListMembersQuery {
  readonly organizationId?: string | undefined
  /** Part of a person's name or email. */
  readonly search?: string | undefined
  /** One role name. Finds people who hold other roles too. */
  readonly role?: string | undefined
  readonly limit?: number | undefined
  readonly offset?: number | undefined
}

/** Body for `POST /organization/remove-member`. */
export interface RemoveMemberBody {
  readonly organizationId?: string | undefined
  /** A member id or the member's email. */
  readonly memberIdOrEmail: string
}

/** Body for `POST /organization/update-member-role`. */
export interface UpdateMemberRoleBody {
  readonly organizationId?: string | undefined
  readonly memberId: string
  readonly role: string
}

/** Body for `auth.api.addMember`, server only. */
export interface AddMemberBody {
  readonly organizationId: string
  readonly userId: string
  readonly role: string
}

/** Body for `auth.api.transferOwnership`, server only. */
export interface TransferOwnershipBody {
  readonly organizationId: string
  /** The member who becomes an owner. */
  readonly userId: string
  /** An owner who stops being one, such as someone who left the company. */
  readonly previousOwnerId?: string | undefined
  /** What the previous owner becomes. Default: the plugin's `autoJoinRole`. */
  readonly previousOwnerRole?: string | undefined
}

/** Body for `POST /organization/has-permission`. */
export interface HasPermissionBody {
  readonly organizationId?: string | undefined
  /** `'project:delete'`, or `{ project: ['delete'] }` for several. */
  readonly permission: string | Readonly<Record<string, readonly string[]>>
}

type Int = z.ZodType<number | undefined, number | string | undefined>
const int = (min: number, max: number): Int =>
  z
    .union([z.number(), z.string()])
    .transform(Number)
    .pipe(z.number().int().min(min).max(max))
    .optional()

/** `limit` (1 to 200) and `offset` for list routes. */
export const paging: { readonly limit: Int; readonly offset: Int } = {
  limit: int(1, 200),
  offset: int(0, 100_000),
}

const permission = z.union([
  z.string().max(200),
  z.record(z.string().max(64), z.array(z.string().max(64)).max(50)),
])

export const createOrganizationBody: StandardSchemaV1<CreateOrganizationBody> = z.object({
  name,
  slug,
  logo: logo.optional(),
  metadata: metadata.optional(),
  keepCurrentActive: z.boolean().optional(),
})
export const updateOrganizationBody: StandardSchemaV1<UpdateOrganizationBody> = z.object({
  ...orgId,
  data: z.object({
    name: name.optional(),
    slug: slug.optional(),
    logo: logo.nullable().optional(),
    metadata: metadata.optional(),
    settings: settings.optional(),
  }),
})
export const organizationIdBody: StandardSchemaV1<OrganizationIdBody> = z.object(orgId)
export const deleteOrganizationBody: StandardSchemaV1<DeleteOrganizationBody> = z.object({
  organizationId: id,
})
export const setActiveBody: StandardSchemaV1<SetActiveBody> = z.object({
  organizationId: id.nullable().optional(),
  organizationSlug: slug.optional(),
})
export const checkSlugBody: StandardSchemaV1<CheckSlugBody> = z.object({ slug })
export const fullOrganizationQuery: StandardSchemaV1<
  Loose<FullOrganizationQuery>,
  FullOrganizationQuery
> = z.object({ ...orgId, organizationSlug: slug.optional() })
export const serverSettingsBody: StandardSchemaV1<ServerSettingsBody> = z.object({
  organizationId: id,
  settings: settings.optional(),
  autoJoinDomain: z
    .string()
    .toLowerCase()
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
      'Use a domain such as acme.com.',
    )
    .nullable()
    .optional(),
})
export const listMembersQuery: StandardSchemaV1<
  Loose<ListMembersQuery>,
  ListMembersQuery
> = z.object({
  ...orgId,
  ...paging,
  search: z.string().trim().min(1).max(200).optional(),
  role: z.string().trim().min(1).max(64).optional(),
})
export const pageQuery: StandardSchemaV1<Loose<PageInput>, PageInput> = z.object(paging)
export const transferOwnershipBody: StandardSchemaV1<TransferOwnershipBody> = z.object({
  organizationId: id,
  userId: id,
  previousOwnerId: id.optional(),
  previousOwnerRole: role.optional(),
})
export const removeMemberBody: StandardSchemaV1<RemoveMemberBody> = z.object({
  ...orgId,
  memberIdOrEmail: z.string().trim().min(1).max(320),
})
export const updateMemberRoleBody: StandardSchemaV1<UpdateMemberRoleBody> = z.object({
  ...orgId,
  memberId: id,
  role,
})
export const addMemberBody: StandardSchemaV1<AddMemberBody> = z.object({
  organizationId: id,
  userId: id,
  role,
})
export const hasPermissionBody: StandardSchemaV1<HasPermissionBody> = z.object({
  ...orgId,
  permission,
})
