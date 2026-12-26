import { AuthwardError, isAuthwardError } from '../domain/errors'
import type { User } from '../domain/models'
import { rememberLinkRequest } from '../endpoints/email-password/email-link'
import { passwordHints, publicUser } from '../endpoints/email-password/guards'
import { emitEvent } from '../events/emit'
import type { EndpointContext } from '../http/endpoint'
import { checkNewPassword } from '../password/check-new-password'
import type { PublicUser } from '../session/session-data'
import { startSession } from '../session/start-session'
import { createCredentialAccount, findUserByEmail } from './accounts'
import { sendVerification } from './notify'
import { pretendToSend } from './send-timing'
import { spendHashTime } from './verify'

type UserRow = User & Record<string, unknown>

/**
 * What a password sign-up answers. When email verification is required, `user` is `null`
 * whether or not the email was already taken, so the answer reveals nothing.
 */
export interface SignUpResult {
  readonly user: PublicUser | null
  readonly signedIn: boolean
}

/** What {@link registerWithPassword} takes. The email is already normalized. */
export interface RegisterInput {
  readonly name: string
  readonly email: string
  readonly password: string
  readonly image?: string | undefined
  /** A checked callback URL for the verification link. */
  readonly callbackURL?: string | undefined
  /** Checked values for extra user fields, such as a username. */
  readonly extra: Readonly<Record<string, unknown>>
  /** More words the password may not lean on, such as the username. */
  readonly hints?: readonly string[]
  /** Runs when the email is taken and the answer must not show it. */
  readonly onHiddenConflict?: () => Promise<void>
}

const pending: SignUpResult = { user: null, signedIn: false }

/** Answers a taken email: an error, or after the same work the same answer as for a new one. */
async function answerTaken(ctx: EndpointContext, input: RegisterInput): Promise<SignUpResult> {
  const { resolved, options } = ctx.context
  if (!resolved.emailAndPassword.requireEmailVerification)
    throw new AuthwardError('USER_ALREADY_EXISTS')
  await rememberLinkRequest(ctx, input.email)
  await spendHashTime(ctx.context, input.password)
  if (resolved.emailVerification.sendOnSignUp)
    await pretendToSend(ctx, options.emailVerification?.sendVerificationEmail)
  await input.onHiddenConflict?.()
  return pending
}

/** Creates the user and password together. `null` when another request took the email first. */
async function createUser(ctx: EndpointContext, input: RegisterInput): Promise<UserRow | null> {
  const { store, resolved } = ctx.context
  const passwordHash = await resolved.emailAndPassword.hasher.hash(input.password)
  try {
    const user = await store.transaction(async (tx) => {
      const created = await tx.create<UserRow>('user', {
        ...input.extra,
        name: input.name,
        email: input.email,
        emailVerified: false,
        image: input.image ?? null,
      })
      if (created) await createCredentialAccount(tx, created.id, passwordHash)
      return created
    })
    if (!user) throw new AuthwardError('FORBIDDEN', { message: 'Sign-up was blocked by a hook.' })
    return user
  } catch (error) {
    const clash = isAuthwardError(error) && error.code === 'CONFLICT'
    if (clash && (await findUserByEmail(store, input.email))) return null
    throw error
  }
}

/**
 * Creates a user with a password the way every password sign-up should: the password passes
 * the configured checks, a taken email gives nothing away when verification is required, and
 * the verification email or the first session follows.
 * @throws AuthwardError USER_ALREADY_EXISTS, or a password error
 */
export async function registerWithPassword(
  ctx: EndpointContext,
  input: RegisterInput,
): Promise<SignUpResult> {
  const { context } = ctx
  const settings = context.resolved.emailAndPassword
  await checkNewPassword(context, input.password, {
    field: 'password',
    hints: [...passwordHints(context, input), ...(input.hints ?? [])],
  })
  if (await findUserByEmail(context.store, input.email)) return answerTaken(ctx, input)
  const user = await createUser(ctx, input)
  if (!user) return answerTaken(ctx, input)
  await emitEvent(ctx, { type: 'user.created', userId: user.id })
  if (context.resolved.emailVerification.sendOnSignUp)
    await sendVerification(ctx, user, { callbackURL: input.callbackURL })
  if (settings.requireEmailVerification || !settings.autoSignIn)
    await rememberLinkRequest(ctx, input.email)
  if (settings.requireEmailVerification) return pending
  if (!settings.autoSignIn) return { user: publicUser(context, user), signedIn: false }
  await startSession(ctx, user.id)
  return { user: publicUser(context, user), signedIn: true }
}
