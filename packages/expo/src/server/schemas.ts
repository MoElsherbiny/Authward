import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'

/** Query for `GET /expo/authorize`. */
export interface AuthorizeQuery {
  readonly provider?: string | undefined
  readonly callback?: string | undefined
  readonly challenge?: string | undefined
  /** A flow from `POST /expo/flow` or `/expo/link-flow`, instead of the other three. */
  readonly flow?: string | undefined
}

/** Body for `POST /expo/flow`. */
export interface FlowBody {
  /** The app link to return to. */
  readonly callback: string
  readonly challenge: string
  /** Sign in through the SSO connection of this work email. */
  readonly ssoEmail?: string | undefined
}

/** Body for `POST /expo/link-flow`. */
export interface LinkFlowBody {
  readonly provider: string
  readonly callback: string
  readonly challenge: string
}

/** Query for `GET /expo/finish`. */
export interface FinishQuery {
  readonly error?: string | undefined
  readonly challenge?: string | undefined
  /** Every method the second step accepts, with commas between. */
  readonly methods?: string | undefined
  readonly flow?: string | undefined
  readonly proof?: string | undefined
}

/** Body for `POST /expo/exchange`. */
export interface ExchangeBody {
  readonly code: string
  readonly verifier: string
}

/** Body for `POST /expo/link`. */
export interface LinkBody extends ExchangeBody {
  /** The sealed proof of the provider account, from the app link. */
  readonly proof: string
}

/** A PKCE S256 challenge: 32 bytes of SHA-256 as base64url without padding. */
export const CHALLENGE: RegExp = /^[A-Za-z0-9_-]{43}$/

const provider = z.string().min(1).max(64)
const callback = z.string().min(1).max(2048)
const challenge = z.string().min(1).max(128)
const sealed = z.string().max(8192)

/** Checks `GET /expo/authorize`. The challenge format is checked in the handler. */
export const authorizeQuery: StandardSchemaV1<AuthorizeQuery> = z
  .object({
    provider: provider.optional(),
    callback: callback.optional(),
    challenge: challenge.optional(),
    flow: sealed.optional(),
  })
  .refine(
    (query) => query.flow || (query.provider && query.callback && query.challenge),
    'Give flow, or provider, callback and challenge.',
  )

/** Checks `POST /expo/flow`. */
export const flowBody: StandardSchemaV1<FlowBody> = z.object({
  callback,
  challenge,
  ssoEmail: z.string().trim().toLowerCase().email().max(255).optional(),
})

/** Checks `POST /expo/link-flow`. */
export const linkFlowBody: StandardSchemaV1<LinkFlowBody> = z.object({
  provider,
  callback,
  challenge,
})

/** Checks `GET /expo/finish`. */
export const finishQuery: StandardSchemaV1<FinishQuery> = z.object({
  error: z.string().max(128).optional(),
  challenge: z.string().max(64).optional(),
  methods: z.string().max(256).optional(),
  flow: sealed.optional(),
  proof: sealed.optional(),
})

const redeemFields = {
  code: z.string().min(1).max(256),
  // 43 to 128 unreserved characters (RFC 7636).
  verifier: z
    .string()
    .min(43)
    .max(128)
    .regex(/^[A-Za-z0-9._~-]+$/),
}

/** Checks `POST /expo/exchange`. */
export const exchangeBody: StandardSchemaV1<ExchangeBody> = z.object(redeemFields)

/** Checks `POST /expo/link`. */
export const linkBody: StandardSchemaV1<LinkBody> = z.object({
  ...redeemFields,
  proof: sealed.min(1),
})
