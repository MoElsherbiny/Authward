import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'
import { type Loose, paging } from '../organization/schemas'
import type { PageInput } from '../shared/page'
import type { ApiKeyPermissions } from './types'

const id = z.string().min(1).max(255)
const name = z.string().trim().min(1).max(64)
const word = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/)
const seconds = z
  .number()
  .int()
  .min(60)
  .max(10 * 365 * 86_400)

/** At most 20 resources of at most 20 actions each. */
const permissions = z
  .record(word, z.array(word).max(20))
  .refine(
    (value) => Object.keys(value).length <= 20,
    'Too many resources.',
  ) as unknown as z.ZodType<ApiKeyPermissions, ApiKeyPermissions>

/** Body for `POST /api-key/create`. */
export interface CreateApiKeyBody {
  readonly name: string
  /** Makes the key belong to this organization. Needs `api-key:create` there. */
  readonly organizationId?: string | undefined
  /** Seconds the key works. `null` for never, when allowed. Default from the options. */
  readonly expiresIn?: number | null | undefined
  /** Permissions to ask for, within `grantablePermissions`. */
  readonly permissions?: ApiKeyPermissions | undefined
}

export const createApiKeyBody: StandardSchemaV1<CreateApiKeyBody> = z.object({
  name,
  organizationId: id.optional(),
  expiresIn: seconds.nullable().optional(),
  permissions: permissions.optional(),
})

/** Body for `POST /api-key/update`. */
export interface UpdateApiKeyBody {
  readonly keyId: string
  readonly name?: string | undefined
  readonly enabled?: boolean | undefined
}

export const updateApiKeyBody: StandardSchemaV1<UpdateApiKeyBody> = z.object({
  keyId: id,
  name: name.optional(),
  enabled: z.boolean().optional(),
})

/** Query for `GET /api-key/list`. */
export interface ListApiKeysQuery extends PageInput {
  /** List this organization's keys, not your own. Needs `api-key:read` there. */
  readonly organizationId?: string | undefined
}

export const listApiKeysQuery: StandardSchemaV1<
  Loose<ListApiKeysQuery>,
  ListApiKeysQuery
> = z.object({ organizationId: id.optional(), ...paging })

/** Body for `POST /api-key/rotate`. */
export interface RotateApiKeyBody {
  readonly keyId: string
  /** Seconds the new secret works. Default from the options; a key that never ends stays so. */
  readonly expiresIn?: number | null | undefined
  /** Seconds the old secret keeps working, up to 7 days. Default 0: it stops at once. */
  readonly gracePeriod?: number | undefined
}

export const rotateApiKeyBody: StandardSchemaV1<RotateApiKeyBody> = z.object({
  keyId: id,
  expiresIn: seconds.nullable().optional(),
  gracePeriod: z
    .number()
    .int()
    .min(0)
    .max(7 * 86_400)
    .optional(),
})

/** Body for routes about one key. */
export interface ApiKeyIdBody {
  readonly keyId: string
}

export const apiKeyIdBody: StandardSchemaV1<ApiKeyIdBody> = z.object({ keyId: id })

export const apiKeyIdQuery: StandardSchemaV1<Loose<ApiKeyIdBody>, ApiKeyIdBody> = z.object({
  keyId: id,
})

/** A per-key limit, or `null` for none. */
type RateLimitInput = { readonly window: number; readonly max: number } | null

const rateLimit: z.ZodType<RateLimitInput, RateLimitInput> = z
  .object({
    window: z.number().int().min(1).max(86_400),
    max: z.number().int().min(1).max(1_000_000),
  })
  .nullable()

/**
 * Body for the server-only `issueApiKey`: any permissions and limits, for any user or
 * organization. Give one of `userId` and `organizationId`.
 */
export interface IssueApiKeyBody {
  readonly userId?: string | undefined
  readonly organizationId?: string | undefined
  readonly name: string
  readonly expiresIn?: number | null | undefined
  readonly permissions?: ApiKeyPermissions | undefined
  /** Per-key limit, or `null` for none. Default from the options. */
  readonly rateLimit?: RateLimitInput | undefined
}

const oneOwner = (value: { userId?: string | undefined; organizationId?: string | undefined }) =>
  (value.userId === undefined) !== (value.organizationId === undefined)

export const issueApiKeyBody: StandardSchemaV1<IssueApiKeyBody> = z
  .object({
    userId: id.optional(),
    organizationId: id.optional(),
    name,
    expiresIn: seconds.nullable().optional(),
    permissions: permissions.optional(),
    rateLimit: rateLimit.optional(),
  })
  .refine(oneOwner, 'Give userId or organizationId.')

/** Query for the server-only `listApiKeysFor`. Give one of `userId` and `organizationId`. */
export interface ApiKeysForQuery extends PageInput {
  readonly userId?: string | undefined
  readonly organizationId?: string | undefined
}

export const apiKeysForQuery: StandardSchemaV1<Loose<ApiKeysForQuery>, ApiKeysForQuery> = z
  .object({ userId: id.optional(), organizationId: id.optional(), ...paging })
  .refine(oneOwner, 'Give userId or organizationId.')

/** Body for the server-only `manageApiKey`. Leave out what stays the same. */
export interface ManageApiKeyBody {
  readonly keyId: string
  readonly name?: string | undefined
  /** `true` also undoes a key that an operator or a directory turned off. */
  readonly enabled?: boolean | undefined
  /** Seconds from now, or `null` for never, when allowed. */
  readonly expiresIn?: number | null | undefined
  readonly permissions?: ApiKeyPermissions | undefined
  readonly rateLimit?: RateLimitInput | undefined
}

export const manageApiKeyBody: StandardSchemaV1<ManageApiKeyBody> = z.object({
  keyId: id,
  name: name.optional(),
  enabled: z.boolean().optional(),
  expiresIn: seconds.nullable().optional(),
  permissions: permissions.optional(),
  rateLimit: rateLimit.optional(),
})

/** Body for the server-only `verifyApiKey`. */
export interface VerifyApiKeyBody {
  readonly key: string
  /** Permissions the request needs. The key must hold all of them. */
  readonly permissions?: ApiKeyPermissions | undefined
}

export const verifyApiKeyBody: StandardSchemaV1<VerifyApiKeyBody> = z.object({
  key: z.string().min(1).max(512),
  permissions: permissions.optional(),
})
