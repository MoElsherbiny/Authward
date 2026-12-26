import { AuthwardError } from '../domain/errors'
import type { User } from '../domain/models'
import { emitEvent } from '../events/emit'
import type { EndpointContext } from '../http/endpoint'
import { findUserByEmail, normalizeEmail } from './accounts'
import { claimUnverifiedUser } from './unproven'

type UserRow = User & Record<string, unknown>

/** Who a passwordless sign-in is for, once the email or phone has been proven. */
export interface PasswordlessUserInput {
  readonly email: string
  /** The method for events, such as `magic-link` or `email-otp`. */
  readonly method: string
  readonly name?: string | undefined
  /** Extra user columns for a new user, such as `phoneNumber`. */
  readonly extra?: Readonly<Record<string, unknown>> | undefined
  /** Refuse to create a user that doesn't exist yet. */
  readonly disableSignUp?: boolean | undefined
}

/** The user for a passwordless sign-in, and whether it was just created. */
export interface PasswordlessUser {
  readonly user: UserRow
  readonly isNew: boolean
}

/**
 * Finds or creates the user for a passwordless sign-in whose email the user just proved, by
 * a link or a code sent to it. The email is marked verified, because proving it is exactly
 * what verification means. When the account was unverified until now, its earlier password,
 * credentials and sessions are removed, because someone else may have made them.
 * @throws AuthwardError SIGNUP_DISABLED when the user doesn't exist and sign-up is off
 */
export async function passwordlessUser(
  ctx: EndpointContext,
  input: PasswordlessUserInput,
): Promise<PasswordlessUser> {
  const { store } = ctx.context
  const email = normalizeEmail(input.email)
  const existing = await findUserByEmail(store, email)
  if (existing) {
    if (existing.emailVerified) return { user: existing, isNew: false }
    return { user: await claimUnverifiedUser(ctx, existing), isNew: false }
  }
  if (input.disableSignUp) throw new AuthwardError('SIGNUP_DISABLED')
  const created = await store.create<UserRow>('user', {
    ...input.extra,
    name: input.name ?? email.split('@')[0] ?? email,
    email,
    emailVerified: true,
    image: null,
  })
  if (!created) throw new AuthwardError('FORBIDDEN', { message: 'Sign-up was blocked by a hook.' })
  await emitEvent(ctx, {
    type: 'user.created',
    userId: created.id,
    detail: { method: input.method },
  })
  return { user: created, isNew: true }
}
