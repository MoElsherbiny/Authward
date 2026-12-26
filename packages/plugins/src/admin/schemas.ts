import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'
import type { PermissionRequest } from '../access/access'
import { type Loose, paging } from '../organization/schemas'
import type { PageInput } from '../shared/page'

const id = z.string().min(1).max(255)
const role = z.string().trim().min(1).max(200)
const email = z.string().trim().toLowerCase().pipe(z.email().max(255))
const count = (min: number, max: number) =>
  z.union([z.number(), z.string()]).transform(Number).pipe(z.number().int().min(min).max(max))

/** Query for `GET /admin/list-users`. Numbers may arrive as strings over HTTP. */
export interface ListUsersQuery {
  /** Text to look for in `searchField`. */
  readonly searchValue?: string | undefined
  readonly searchField?: 'email' | 'name' | undefined
  /** At most 100. Default 50. */
  readonly limit?: number | undefined
  readonly offset?: number | undefined
  readonly sortBy?: 'createdAt' | 'email' | 'name' | undefined
  readonly sortDirection?: 'asc' | 'desc' | undefined
  readonly filterField?: 'role' | 'banned' | 'emailVerified' | undefined
  readonly filterValue?: string | undefined
}

export const listUsersQuery: StandardSchemaV1<Loose<ListUsersQuery>, ListUsersQuery> = z.object({
  searchValue: z.string().trim().min(1).max(255).optional(),
  searchField: z.enum(['email', 'name']).optional(),
  limit: count(1, 100).optional(),
  offset: count(0, 1_000_000).optional(),
  sortBy: z.enum(['createdAt', 'email', 'name']).optional(),
  sortDirection: z.enum(['asc', 'desc']).optional(),
  filterField: z.enum(['role', 'banned', 'emailVerified']).optional(),
  filterValue: z.string().trim().min(1).max(200).optional(),
})

/** Query for routes about one user, such as `GET /admin/get-user`. */
export interface UserIdQuery {
  readonly userId: string
}

export const userIdQuery: StandardSchemaV1<Loose<UserIdQuery>, UserIdQuery> = z.object({
  userId: id,
})

/** Body for routes about one user. */
export type UserIdBody = UserIdQuery

export const userIdBody: StandardSchemaV1<UserIdBody> = z.object({ userId: id })

/** Body for `POST /admin/create-user`. Without a password the user signs in another way. */
export interface CreateUserBody {
  readonly email: string
  readonly name: string
  readonly password?: string | undefined
  readonly role?: string | undefined
  readonly emailVerified?: boolean | undefined
  /** Extra user fields that sign-up accepts. */
  readonly data?: Record<string, unknown> | undefined
}

const data = z
  .record(z.string(), z.unknown())
  .refine((value) => JSON.stringify(value).length <= 8192, 'Keep data under 8 KB.')

export const createUserBody: StandardSchemaV1<CreateUserBody> = z.object({
  email,
  name: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(1024).optional(),
  role: role.optional(),
  emailVerified: z.boolean().optional(),
  data: data.optional(),
})

/** Body for `POST /admin/update-user`. Email, roles and bans have their own routes. */
export interface UpdateUserBody {
  readonly userId: string
  readonly data: {
    readonly name?: string | undefined
    readonly image?: string | null | undefined
    readonly emailVerified?: boolean | undefined
    readonly [field: string]: unknown
  }
}

export const updateUserBody: StandardSchemaV1<UpdateUserBody> = z.object({
  userId: id,
  data: z
    .looseObject({
      name: z.string().trim().min(1).max(255).optional(),
      image: z
        .url()
        .max(2048)
        .refine((value) => /^https?:\/\//i.test(value), 'Use an http or https link.')
        .nullable()
        .optional(),
      emailVerified: z.boolean().optional(),
    })
    .refine((value) => JSON.stringify(value).length <= 8192, 'Keep data under 8 KB.'),
})

/** Body for `POST /admin/set-role`: one role or a comma-separated list. */
export interface SetRoleBody {
  readonly userId: string
  readonly role: string
}

export const setRoleBody: StandardSchemaV1<SetRoleBody> = z.object({ userId: id, role })

/** Body for `POST /admin/ban-user`. Without `banExpiresIn` the ban lasts until lifted. */
export interface BanUserBody {
  readonly userId: string
  readonly banReason?: string | undefined
  /** Seconds until the ban ends, from 60 to 10 years. */
  readonly banExpiresIn?: number | undefined
}

export const banUserBody: StandardSchemaV1<BanUserBody> = z.object({
  userId: id,
  banReason: z.string().trim().min(1).max(500).optional(),
  banExpiresIn: z.number().int().min(60).max(315_360_000).optional(),
})

/** Body for `POST /admin/set-user-password`. */
export interface SetPasswordBody {
  readonly userId: string
  readonly newPassword: string
}

export const setPasswordBody: StandardSchemaV1<SetPasswordBody> = z.object({
  userId: id,
  newPassword: z.string().min(1).max(1024),
})

/** Body for `POST /admin/revoke-user-session`. */
export interface RevokeUserSessionBody {
  readonly userId: string
  readonly sessionId: string
}

export const revokeUserSessionBody: StandardSchemaV1<RevokeUserSessionBody> = z.object({
  userId: id,
  sessionId: id,
})

/** Body for `POST /admin/has-permission`. */
export interface AdminPermissionBody {
  readonly permission: PermissionRequest
}

export const adminPermissionBody: StandardSchemaV1<AdminPermissionBody> = z.object({
  permission: z.union([
    z.string().min(3).max(200),
    z
      .record(z.string().max(100), z.array(z.string().max(100)).max(50))
      .refine((grants) => Object.keys(grants).length <= 20, 'Ask about 20 resources at most.'),
  ]) as unknown as z.ZodType<PermissionRequest, PermissionRequest>,
})

/** Query for `GET /admin/list-api-keys`. */
export interface AdminApiKeysQuery extends PageInput {
  readonly userId: string
}

export const adminApiKeysQuery: StandardSchemaV1<
  Loose<AdminApiKeysQuery>,
  AdminApiKeysQuery
> = z.object({ userId: id, ...paging })

/** Body for `POST /admin/revoke-api-key`. */
export interface AdminApiKeyBody {
  readonly keyId: string
}

export const adminApiKeyBody: StandardSchemaV1<AdminApiKeyBody> = z.object({ keyId: id })
