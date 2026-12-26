import type { JSONWebKeySet } from 'jose'
import { z } from 'zod'
import { MAX_OVERLAP } from '../secrets'
import type { JwtAlgorithm } from '../types'

const name = z.string().trim().min(1).max(100)
const uris = z.array(z.string().min(1).max(2000)).max(10)
const scopes = z.array(z.string().min(1).max(64)).max(30)
const clientId = z.string().min(1).max(128)
const algorithm = z.enum(['ES256', 'EdDSA', 'RS256'])
const jwks: z.ZodType<JSONWebKeySet, JSONWebKeySet> = z.object({
  keys: z
    .array(z.looseObject({ kty: z.enum(['EC', 'RSA', 'OKP']) }))
    .min(1)
    .max(10),
})

/** The settings of a client that can be set when it is made and changed later. */
export type OidcClientSettings = {
  /** Where to send the user after `/oidc/logout`. Matched exactly. */
  postLogoutRedirectURIs?: string[] | undefined
  /** Called with a logout token when a user's session ends. `null` turns it off. */
  backchannelLogoutURI?: string | null | undefined
  /** The algorithm of its ID tokens. `null` or left out: the plugin's `algorithm`. */
  idTokenAlgorithm?: JwtAlgorithm | null | undefined
  /** The client's public keys. It then signs in with `private_key_jwt`, without a secret. */
  jwks?: JSONWebKeySet | undefined
  /** The APIs this client runs. It may introspect the tokens meant for them. */
  introspects?: string[] | undefined
  /** Only for your own first-party apps: the user is never asked to agree. */
  skipConsent?: boolean | undefined
}

/** Body of `createOidcClient`. */
export type CreateOidcClientBody = OidcClientSettings & {
  name: string
  type: 'public' | 'confidential'
  /** Leave out only for a client that just introspects tokens. */
  redirectURIs?: string[] | undefined
  /** Leave out only for a client that just introspects tokens. */
  scopes?: string[] | undefined
}

/** Body of `updateOidcClient`. Only the fields you send change. */
export type UpdateOidcClientBody = OidcClientSettings & {
  clientId: string
  name?: string | undefined
  redirectURIs?: string[] | undefined
  scopes?: string[] | undefined
  disabled?: boolean | undefined
}

/** A body naming one client. */
export type OidcClientIdBody = { clientId: string }

/** Body of `rotateOidcClientSecret`. */
export type RotateOidcSecretBody = {
  clientId: string
  /** Seconds the old secret keeps working too, up to a week. Default 0: it stops at once. */
  overlap?: number | undefined
}

const settings = {
  postLogoutRedirectURIs: uris.optional(),
  backchannelLogoutURI: z.string().max(2000).nullable().optional(),
  idTokenAlgorithm: algorithm.nullable().optional(),
  jwks: jwks.optional(),
  introspects: z.array(z.string().max(255)).max(20).optional(),
  skipConsent: z.boolean().optional(),
}

/** Validates `createOidcClient`. */
export const createOidcClientBody: z.ZodType<CreateOidcClientBody, CreateOidcClientBody> = z
  .object({
    name,
    type: z.enum(['public', 'confidential']),
    redirectURIs: uris.optional(),
    scopes: scopes.optional(),
    ...settings,
  })
  .refine(
    (body) => body.introspects?.length || (body.redirectURIs?.length && body.scopes?.length),
    'Give redirectURIs and scopes, or introspects for a client that only introspects tokens.',
  )
  .refine(
    (body) => body.type === 'confidential' || !(body.jwks || body.introspects?.length),
    'Only a confidential client can have jwks or introspects.',
  )

/** Validates `updateOidcClient`. */
export const updateOidcClientBody: z.ZodType<UpdateOidcClientBody, UpdateOidcClientBody> = z.object(
  {
    clientId,
    name: name.optional(),
    redirectURIs: uris.min(1).optional(),
    scopes: scopes.min(1).optional(),
    disabled: z.boolean().optional(),
    ...settings,
  },
)

/** Validates a body naming one client. */
export const oidcClientIdBody: z.ZodType<OidcClientIdBody, OidcClientIdBody> = z.object({
  clientId,
})

/** Validates `rotateOidcClientSecret`. */
export const rotateOidcSecretBody: z.ZodType<RotateOidcSecretBody, RotateOidcSecretBody> = z.object(
  { clientId, overlap: z.number().int().min(0).max(MAX_OVERLAP).optional() },
)
