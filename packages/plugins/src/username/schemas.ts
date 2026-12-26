import { imageUrl, type StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'

const username = z.string().trim().min(1).max(256)
const password = z.string().min(1).max(1024)
const callbackURL = z.string().max(2048).optional()
const email = z.string().trim().toLowerCase().pipe(z.email().max(255))

/** Body for `signUpUsername`. Extra user fields that email sign-up accepts may be sent too. */
export interface SignUpUsernameBody {
  readonly username: string
  readonly password: string
  /** Needed unless `emailOptional` is on. */
  readonly email?: string | undefined
  /** Default the username. */
  readonly name?: string | undefined
  readonly image?: string | undefined
  readonly callbackURL?: string | undefined
}

export const signUpBody: StandardSchemaV1<SignUpUsernameBody> = z.looseObject({
  username,
  password,
  email: email.optional(),
  name: z.string().trim().min(1).max(255).optional(),
  image: imageUrl.optional(),
  callbackURL,
})

/** Body for `signInUsername`. */
export interface SignInUsernameBody {
  readonly username: string
  readonly password: string
  /** Where the verification link leads, when one is sent. */
  readonly callbackURL?: string | undefined
}

export const signInBody: StandardSchemaV1<SignInUsernameBody> = z.object({
  username,
  password,
  callbackURL,
})

/** Body for `isUsernameAvailable`. */
export interface UsernameBody {
  readonly username: string
}

export const usernameBody: StandardSchemaV1<UsernameBody> = z.object({ username })

/** Body for `changeUsername`. */
export interface ChangeUsernameBody {
  readonly username: string
  /** The current password. Without it the session must be fresh. */
  readonly password?: string | undefined
}

export const changeBody: StandardSchemaV1<ChangeUsernameBody> = z.object({
  username,
  password: password.optional(),
})
