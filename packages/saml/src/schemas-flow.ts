import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'

/** The form the identity provider posts to the assertion consumer service. */
export interface AcsBody {
  readonly SAMLResponse: string
  readonly RelayState?: string | undefined
}
export const acsBody: StandardSchemaV1<AcsBody> = z.object({
  SAMLResponse: z.string().min(1).max(700_000),
  RelayState: z.string().max(512).optional(),
})

/** Query of `GET /saml/complete/:providerId`. */
export interface CompleteQuery {
  readonly ticket?: string | undefined
  readonly error?: string | undefined
}
export const completeQuery: StandardSchemaV1<CompleteQuery> = z.object({
  ticket: z.string().max(16_384).optional(),
  error: z
    .string()
    .regex(/^[a-z_]{1,48}$/)
    .optional(),
})

/** Query of `GET /saml/post/:providerId`. */
export interface PostQuery {
  readonly request: string
}
export const postQuery: StandardSchemaV1<PostQuery> = z.object({
  request: z.string().min(1).max(4096),
})

/** Body for `POST /saml/logout`. */
export interface LogoutBody {
  /** Where the browser goes once signed out. Default `/`. */
  readonly callbackURL?: string | undefined
  /** Answer the URL without asking the client to follow it. */
  readonly disableRedirect?: boolean | undefined
}
export const logoutBody: StandardSchemaV1<LogoutBody> = z.object({
  callbackURL: z.string().max(2048).optional(),
  disableRedirect: z.boolean().optional(),
})

/** A logout message, in a URL or a form. It holds a request or a response, never both. */
export interface SloMessage {
  readonly SAMLRequest?: string | undefined
  readonly SAMLResponse?: string | undefined
  readonly RelayState?: string | undefined
  readonly SigAlg?: string | undefined
  readonly Signature?: string | undefined
}
const message = z.string().min(1).max(100_000).optional()
const oneMessage = (value: SloMessage) =>
  (value.SAMLRequest === undefined) !== (value.SAMLResponse === undefined)
const slo = {
  SAMLRequest: message,
  SAMLResponse: message,
  RelayState: z.string().max(1024).optional(),
}
export const sloQuery: StandardSchemaV1<SloMessage> = z
  .object({
    ...slo,
    SigAlg: z.string().max(256),
    Signature: z.string().max(4096),
  })
  .refine(oneMessage, 'Send one SAML message.')
export const sloBody: StandardSchemaV1<SloMessage> = z
  .object(slo)
  .refine(oneMessage, 'Send one SAML message.')
