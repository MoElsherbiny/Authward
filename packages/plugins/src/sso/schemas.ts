import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'
import type { RoleMappingInput } from './role-rules'

const id = z.string().min(1).max(255)
const domain = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    'Use a domain such as acme.com.',
  )
const providerId = z
  .string()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and dashes.')
const httpsUrl = z
  .string()
  .max(2048)
  .url()
  .refine((value) => /^https:\/\//i.test(value), 'Use an https URL.')
const roleName = z.string().trim().min(1).max(64)
const scope = z.string().regex(/^[\x21\x23-\x5B\x5D-\x7E]{1,100}$/, 'Not a valid scope.')

/** Body for the domain routes. */
export interface DomainBody {
  readonly organizationId: string
  readonly domain: string
}
export const domainBody: StandardSchemaV1<DomainBody> = z.object({ organizationId: id, domain })

/** Body for `auth.api.recheckSsoDomains`, server only. */
export interface RecheckDomainsBody {
  /** Most domains to look at in one call, 1 to 500. Default 100. */
  readonly limit?: number | undefined
}
export const recheckDomainsBody: StandardSchemaV1<RecheckDomainsBody> = z.object({
  limit: z.number().int().min(1).max(500).optional(),
})

/** Query for the list routes. */
export interface OrganizationQuery {
  readonly organizationId: string
}
export const organizationQuery: StandardSchemaV1<OrganizationQuery> = z.object({
  organizationId: id,
})

const group = z.string().min(1).max(256)
/** A group to role mapping: a list of rules in order, or an object. At most 100 groups. */
export const roleMapping: z.ZodType<RoleMappingInput, RoleMappingInput> = z
  .union([z.array(z.object({ group, role: roleName })), z.record(group, roleName)])
  .refine((value) => Object.keys(value).length <= 100, 'Map at most 100 groups.')

const connectionFields = {
  name: z.string().trim().min(1).max(100),
  clientId: z.string().min(1).max(512),
  clientSecret: z.string().min(1).max(2048).nullable().optional(),
  scopes: z.array(scope).max(20).optional(),
  groupsClaim: z
    .string()
    .regex(/^[A-Za-z0-9_:./-]{1,100}$/)
    .nullable()
    .optional(),
  tokenAuth: z.enum(['basic', 'post']).nullable().optional(),
  trustUnverifiedEmail: z.boolean().optional(),
  roleMapping: roleMapping.optional(),
  defaultRole: roleName.nullable().optional(),
  enabled: z.boolean().optional(),
}

/** Body for `POST /sso/connections`. */
export interface CreateConnectionBody {
  readonly organizationId: string
  readonly providerId: string
  readonly name: string
  /** The identity provider's issuer. Its discovery document is read to check it. */
  readonly issuer: string
  readonly clientId: string
  readonly clientSecret?: string | null | undefined
  readonly scopes?: string[] | undefined
  readonly groupsClaim?: string | null | undefined
  readonly tokenAuth?: 'basic' | 'post' | null | undefined
  readonly trustUnverifiedEmail?: boolean | undefined
  readonly roleMapping?: RoleMappingInput | undefined
  readonly defaultRole?: string | null | undefined
  readonly enabled?: boolean | undefined
}
export const createConnectionBody: StandardSchemaV1<CreateConnectionBody> = z.object({
  organizationId: id,
  providerId,
  issuer: httpsUrl,
  ...connectionFields,
})

/** Body for `POST /sso/connections/update`. Leave out what stays the same. */
export interface UpdateConnectionBody {
  readonly id: string
  readonly name?: string | undefined
  readonly issuer?: string | undefined
  readonly clientId?: string | undefined
  readonly clientSecret?: string | null | undefined
  readonly scopes?: string[] | undefined
  readonly groupsClaim?: string | null | undefined
  readonly tokenAuth?: 'basic' | 'post' | null | undefined
  readonly trustUnverifiedEmail?: boolean | undefined
  readonly roleMapping?: RoleMappingInput | undefined
  readonly defaultRole?: string | null | undefined
  readonly enabled?: boolean | undefined
  /** Change it only while it is off, so nothing already approved can change. */
  readonly onlyIfDisabled?: boolean | undefined
}
export const updateConnectionBody: StandardSchemaV1<UpdateConnectionBody> = z.object({
  id,
  ...connectionFields,
  name: connectionFields.name.optional(),
  clientId: connectionFields.clientId.optional(),
  issuer: httpsUrl.optional(),
  onlyIfDisabled: z.boolean().optional(),
})

/** Body for `POST /sso/connections/delete`. */
export interface ConnectionIdBody {
  readonly id: string
}
export const connectionIdBody: StandardSchemaV1<ConnectionIdBody> = z.object({ id })

/** Body for `POST /sign-in/sso`. Give one of `email`, `organizationSlug` or `providerId`. */
export interface SignInSsoBody {
  readonly email?: string | undefined
  readonly organizationSlug?: string | undefined
  readonly providerId?: string | undefined
  readonly callbackURL?: string | undefined
  readonly errorCallbackURL?: string | undefined
  readonly newUserCallbackURL?: string | undefined
  /** Answer the URL without asking the client to follow it. */
  readonly disableRedirect?: boolean | undefined
}
const callback = z.string().max(2048).optional()
export const signInSsoBody: StandardSchemaV1<SignInSsoBody> = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320).optional(),
    organizationSlug: z.string().min(2).max(48).optional(),
    providerId: providerId.optional(),
    callbackURL: callback,
    errorCallbackURL: callback,
    newUserCallbackURL: callback,
    disableRedirect: z.boolean().optional(),
  })
  .refine(
    (body) => [body.email, body.organizationSlug, body.providerId].some(Boolean),
    'Give email, organizationSlug or providerId.',
  )

/** Query of `GET /sso/callback/:providerId`. */
export interface SsoCallbackQuery {
  readonly code?: string | undefined
  readonly state?: string | undefined
  readonly error?: string | undefined
}
export const ssoCallbackQuery: StandardSchemaV1<SsoCallbackQuery> = z.object({
  code: z.string().max(4096).optional(),
  state: z.string().max(512).optional(),
  error: z.string().max(256).optional(),
})
