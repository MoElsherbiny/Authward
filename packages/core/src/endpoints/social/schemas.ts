import { z } from 'zod'
import type { StandardSchemaV1 } from '../../validation/standard-schema'

const providerId = z.string().min(1).max(64)
const url = z.string().max(2048).optional()
const password = z.string().min(1).max(1024).optional()
const scopes = z.array(z.string().min(1).max(200)).max(50).optional()

/** An ID token from a native or one-tap sign-in, sent straight to the server. */
export interface IdTokenInput {
  readonly token: string
  /** The nonce your app sent to the provider. It must match the token's, when it has one. */
  readonly nonce?: string | undefined
  readonly accessToken?: string | undefined
  readonly refreshToken?: string | undefined
}

/** Body for `signInSocial`. */
export interface SignInSocialBody {
  readonly provider: string
  /** Where to go after sign-in. A path, or a URL on a trusted origin. */
  readonly callbackURL?: string | undefined
  /** Where to go when sign-in fails, with `?error=` added. Default `callbackURL`. */
  readonly errorCallbackURL?: string | undefined
  /** Where new users go after their first sign-in. Default `callbackURL`. */
  readonly newUserCallbackURL?: string | undefined
  /** Scopes to ask for on top of the provider's. */
  readonly scopes?: readonly string[] | undefined
  /** Fills in the account picker at the provider, such as an email. */
  readonly loginHint?: string | undefined
  /** Return the URL without the client following it. */
  readonly disableRedirect?: boolean | undefined
  /** Sign in with an ID token instead of a redirect. */
  readonly idToken?: IdTokenInput | undefined
}

export const signInSocialBody: StandardSchemaV1<SignInSocialBody> = z.object({
  provider: providerId,
  callbackURL: url,
  errorCallbackURL: url,
  newUserCallbackURL: url,
  scopes,
  loginHint: z.string().max(320).optional(),
  disableRedirect: z.boolean().optional(),
  idToken: z
    .object({
      token: z.string().min(1).max(16_384),
      nonce: z.string().max(512).optional(),
      accessToken: z.string().max(8192).optional(),
      refreshToken: z.string().max(8192).optional(),
    })
    .optional(),
})

/** Body for `linkSocial`. */
export interface LinkSocialBody {
  readonly provider: string
  readonly callbackURL?: string | undefined
  readonly errorCallbackURL?: string | undefined
  readonly scopes?: readonly string[] | undefined
  readonly disableRedirect?: boolean | undefined
  /** The current password. Without it the session must be fresh. */
  readonly password?: string | undefined
}

export const linkSocialBody: StandardSchemaV1<LinkSocialBody> = z.object({
  provider: providerId,
  callbackURL: url,
  errorCallbackURL: url,
  scopes,
  disableRedirect: z.boolean().optional(),
  password,
})

/** What a provider sends back to the callback, in the query or a posted form. */
export interface CallbackInput {
  readonly code?: string | undefined
  readonly state?: string | undefined
  readonly error?: string | undefined
  readonly error_description?: string | undefined
  /** Apple sends the user's name here, once, on the first sign-in. */
  readonly user?: string | undefined
  /** The provider's issuer, sent by providers that follow RFC 9207. */
  readonly iss?: string | undefined
}

export const callbackInput: StandardSchemaV1<CallbackInput> = z.object({
  code: z.string().max(4096).optional(),
  state: z.string().max(512).optional(),
  error: z.string().max(256).optional(),
  error_description: z.string().max(1024).optional(),
  user: z.string().max(4096).optional(),
  iss: z.string().max(2048).optional(),
})

/** Body for `getAccessToken` and `refreshToken`. */
export interface AccountBody {
  readonly providerId: string
  /** The provider's id for the account, when the user linked more than one. */
  readonly accountId?: string | undefined
}

export const accountBody: StandardSchemaV1<AccountBody> = z.object({
  providerId: z.string().min(1).max(64),
  accountId: z.string().min(1).max(255).optional(),
})

/** Body for `unlinkAccount`. */
export interface UnlinkAccountBody extends AccountBody {
  /** The current password. Without it the session must be fresh. */
  readonly password?: string | undefined
}

export const unlinkAccountBody: StandardSchemaV1<UnlinkAccountBody> = z.object({
  providerId: z.string().min(1).max(64),
  accountId: z.string().min(1).max(255).optional(),
  password,
})

/** Query for the error page. */
export interface ErrorPageQuery {
  readonly error?: string | undefined
}

export const errorPageQuery: StandardSchemaV1<ErrorPageQuery> = z.object({
  error: z.string().max(64).optional(),
})
