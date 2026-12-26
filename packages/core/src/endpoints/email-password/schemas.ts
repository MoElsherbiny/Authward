import { z } from 'zod'
import type { StandardSchemaV1 } from '../../validation/standard-schema'

/** An email address, trimmed and in lower case. */
const email = z.string().trim().toLowerCase().pipe(z.email().max(255))

/** A password field. Length limits come from the options and are checked later. */
const password = z.string().min(1).max(1024)
const callbackURL = z.string().max(2048).optional()
const token = z.string().min(1).max(256)

/** A link to an avatar. Only web links, so `javascript:` can't be stored as one. */
export const imageUrl: z.ZodType<string, string> = z
  .url()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), 'Use an http or https link.')

/** Body for `signUpEmail`. */
export interface SignUpBody {
  readonly name: string
  readonly email: string
  readonly password: string
  readonly image?: string | undefined
  readonly callbackURL?: string | undefined
}

/** Extra keys are kept, so sign-up can read extra user fields set in the options. */
export const signUpBody: StandardSchemaV1<SignUpBody> = z.looseObject({
  name: z.string().trim().min(1).max(255),
  email,
  password,
  image: imageUrl.optional(),
  callbackURL,
})

/** Body for `signInEmail`. */
export interface SignInBody {
  readonly email: string
  readonly password: string
  readonly callbackURL?: string | undefined
}

export const signInBody: StandardSchemaV1<SignInBody> = z.object({ email, password, callbackURL })

/** Body for `sendVerificationEmail`. */
export interface EmailBody {
  readonly email: string
  readonly callbackURL?: string | undefined
}

export const sendVerificationBody: StandardSchemaV1<EmailBody> = z.object({ email, callbackURL })

/** Query for `verifyEmail` and `deleteUserCallback`. */
export interface TokenQuery {
  readonly token: string
  readonly callbackURL?: string | undefined
}

export const tokenQuery: StandardSchemaV1<TokenQuery> = z.object({ token, callbackURL })

/** Body for `requestPasswordReset`. */
export interface RequestResetBody {
  readonly email: string
  /** Where the reset link sends the user, with `?token=` added. */
  readonly redirectTo?: string | undefined
}

export const requestResetBody: StandardSchemaV1<RequestResetBody> = z.object({
  email,
  redirectTo: callbackURL,
})

/** Query for `resetPasswordCallback`. */
export interface ResetCallbackQuery {
  readonly callbackURL: string
}

export const resetCallbackQuery: StandardSchemaV1<ResetCallbackQuery> = z.object({
  callbackURL: z.string().min(1).max(2048),
})

/** Body for `resetPassword`. */
export interface ResetPasswordBody {
  readonly token: string
  readonly newPassword: string
}

export const resetPasswordBody: StandardSchemaV1<ResetPasswordBody> = z.object({
  token,
  newPassword: password,
})

/** Body for `setPassword`. */
export interface SetPasswordBody {
  readonly newPassword: string
}

export const setPasswordBody: StandardSchemaV1<SetPasswordBody> = z.object({
  newPassword: password,
})

/** Body for `changePassword`. */
export interface ChangePasswordBody {
  readonly currentPassword: string
  readonly newPassword: string
  /** Also sign out every other device. Default false. */
  readonly revokeOtherSessions?: boolean | undefined
}

export const changePasswordBody: StandardSchemaV1<ChangePasswordBody> = z.object({
  currentPassword: password,
  newPassword: password,
  revokeOtherSessions: z.boolean().optional(),
})

/** Body for `changeEmail`. */
export interface ChangeEmailBody {
  readonly newEmail: string
  /** The current password. Without it the session must be fresh. */
  readonly password?: string | undefined
  readonly callbackURL?: string | undefined
}

export const changeEmailBody: StandardSchemaV1<ChangeEmailBody> = z.object({
  newEmail: email,
  password: password.optional(),
  callbackURL,
})

/** Body for `deleteUser`. */
export interface DeleteUserBody {
  /** The current password. Without it the session must be fresh. */
  readonly password?: string | undefined
  readonly callbackURL?: string | undefined
}

export const deleteUserBody: StandardSchemaV1<DeleteUserBody | undefined, DeleteUserBody> = z
  .object({ password: password.optional(), callbackURL })
  .optional()
  .transform((value) => value ?? {})
