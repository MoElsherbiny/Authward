import type { StandardSchemaV1 } from '@authward/core'
import { type RoleMappingInput, ssoRoleMappingSchema } from '@authward/plugins'
import { z } from 'zod'
import type { SamlAttributeMapping } from './types'

const id = z.string().min(1).max(255)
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
const entityId = z.string().trim().min(1).max(1024)
const roleName = z.string().trim().min(1).max(64)
const attribute = z.string().trim().min(1).max(256)
const certificate = z.string().min(100).max(16_384)

const attributeMapping: z.ZodType<SamlAttributeMapping, SamlAttributeMapping> = z
  .object({
    email: attribute.optional(),
    name: attribute.optional(),
    groups: attribute.optional(),
    subject: attribute.optional(),
  })
  .strict() as z.ZodType<SamlAttributeMapping, SamlAttributeMapping>

const fields = {
  name: z.string().trim().min(1).max(100),
  idpEntityId: entityId,
  idpSsoUrl: httpsUrl,
  idpCertificates: z.array(certificate).min(1).max(4),
  idpSsoBinding: z.enum(['redirect', 'post']).optional(),
  signRequests: z.boolean().optional(),
  idpSloUrl: httpsUrl.nullable().optional(),
  spEntityId: entityId.nullable().optional(),
  nameIdFormat: z
    .string()
    .regex(/^urn:oasis:names:tc:SAML:(1\.1|2\.0):nameid-format:[A-Za-z]{1,40}$/)
    .nullable()
    .optional(),
  attributeMapping: attributeMapping.optional(),
  roleMapping: ssoRoleMappingSchema.optional(),
  defaultRole: roleName.nullable().optional(),
  allowIdpInitiated: z.boolean().optional(),
  idpInitiatedURL: z.string().min(1).max(2048).nullable().optional(),
  relayStateAsURL: z.boolean().optional(),
  wantResponseSigned: z.boolean().optional(),
  enabled: z.boolean().optional(),
}

/** The fields a connection can set. Leave out what stays the same. */
export interface ConnectionFields {
  readonly name?: string | undefined
  readonly idpEntityId?: string | undefined
  readonly idpSsoUrl?: string | undefined
  readonly idpCertificates?: string[] | undefined
  readonly idpSsoBinding?: 'redirect' | 'post' | undefined
  readonly signRequests?: boolean | undefined
  readonly idpSloUrl?: string | null | undefined
  readonly spEntityId?: string | null | undefined
  readonly nameIdFormat?: string | null | undefined
  readonly attributeMapping?: SamlAttributeMapping | undefined
  readonly roleMapping?: RoleMappingInput | undefined
  readonly defaultRole?: string | null | undefined
  readonly allowIdpInitiated?: boolean | undefined
  readonly idpInitiatedURL?: string | null | undefined
  readonly relayStateAsURL?: boolean | undefined
  readonly wantResponseSigned?: boolean | undefined
  readonly enabled?: boolean | undefined
}

/** Body for `POST /saml/connections`. */
export interface CreateSamlBody extends ConnectionFields {
  readonly organizationId: string
  readonly providerId: string
  readonly name: string
  readonly idpEntityId: string
  readonly idpSsoUrl: string
  readonly idpCertificates: string[]
}
export const createSamlBody: StandardSchemaV1<CreateSamlBody> = z.object({
  organizationId: id,
  providerId,
  ...fields,
})

/** Body for `POST /saml/connections/update`. */
export interface UpdateSamlBody extends ConnectionFields {
  readonly id: string
}
export const updateSamlBody: StandardSchemaV1<UpdateSamlBody> = z.object({
  id,
  ...fields,
  name: fields.name.optional(),
  idpEntityId: entityId.optional(),
  idpSsoUrl: httpsUrl.optional(),
  idpCertificates: fields.idpCertificates.optional(),
})

/** Body for the routes that take one connection. */
export interface SamlIdBody {
  readonly id: string
}
export const samlIdBody: StandardSchemaV1<SamlIdBody> = z.object({ id })

/** Query for `GET /saml/connections`. */
export interface SamlOrganizationQuery {
  readonly organizationId: string
}
export const samlOrganizationQuery: StandardSchemaV1<SamlOrganizationQuery> = z.object({
  organizationId: id,
})

/** Body for `POST /saml/connections/parse-metadata`: the identity provider's metadata XML. */
export interface ParseMetadataBody {
  readonly xml: string
}
export const parseMetadataBody: StandardSchemaV1<ParseMetadataBody> = z.object({
  xml: z
    .string()
    .min(1)
    .max(512 * 1024),
})

/** Body for `POST /sign-in/saml`. Give one of `email`, `organizationSlug` or `providerId`. */
export interface SignInSamlBody {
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
export const signInSamlBody: StandardSchemaV1<SignInSamlBody> = z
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
