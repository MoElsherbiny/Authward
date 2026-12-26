import {
  type AnyEndpoint,
  AuthwardError,
  checkCallbackURL,
  checkPasswordSignIn,
  confirmIdentity,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  finishPasswordSignIn,
  isAuthwardError,
  readAdditionalInput,
  registerWithPassword,
  requireSession,
  type SessionData,
  type SignInChallenge,
  type SignUpResult,
  type StandardSchemaV1,
  sendVerification,
} from '@authward/core'
import { pluginError } from '../shared/errors'
import {
  type ChangeUsernameBody,
  changeBody,
  type SignInUsernameBody,
  type SignUpUsernameBody,
  signInBody,
  signUpBody,
  type UsernameBody,
  usernameBody,
} from './schemas'
import {
  claimUsername,
  findUserByUsername,
  holdName,
  type UsernameUser,
  usernameProblem,
} from './service'
import type { ResolvedUsername, UsernameAvailability } from './types'

type Post<P extends string, B, R> = Endpoint<P, 'POST', StandardSchemaV1<B>, undefined, R>

/** What `changeUsername` answers. */
export interface ChangeUsernameResult {
  /** The normalized name, used to sign in. */
  readonly username: string
  /** The name as the user typed it. */
  readonly displayUsername: string
}

/** The endpoints `username` adds. */
export interface UsernameEndpoints {
  readonly [name: string]: AnyEndpoint
  readonly signUpUsername: Post<'/sign-up/username', SignUpUsernameBody, SignUpResult>
  readonly signInUsername: Post<
    '/sign-in/username',
    SignInUsernameBody,
    SessionData | SignInChallenge
  >
  readonly isUsernameAvailable: Post<'/username/available', UsernameBody, UsernameAvailability>
  readonly changeUsername: Post<'/username/change', ChangeUsernameBody, ChangeUsernameResult>
}

function requirePasswords(ctx: EndpointContext): void {
  if (!ctx.context.resolved.emailAndPassword.enabled) throw new AuthwardError('FEATURE_DISABLED')
}

/** Turns the unique column's refusal, when two requests race, into `USERNAME_TAKEN`. */
async function orTaken<T>(work: Promise<T>): Promise<T> {
  try {
    return await work
  } catch (error) {
    if (isAuthwardError(error) && error.code === 'CONFLICT') throw pluginError('USERNAME_TAKEN')
    throw error
  }
}

function emailFor(settings: ResolvedUsername, given: string | undefined): string {
  if (given !== undefined) return given
  if (settings.emailOptional) return `${crypto.randomUUID()}@no-email.invalid`
  throw new AuthwardError('VALIDATION_ERROR', {
    issues: [{ path: ['body', 'email'], message: 'Required' }],
  })
}

/** Builds the username endpoints for these settings. */
export function usernameEndpoints(settings: ResolvedUsername): UsernameEndpoints {
  /**
   * Creates a user with a username and password. A taken username says so. A taken email
   * follows the same rules as `signUpEmail`.
   */
  const signUpUsername: UsernameEndpoints['signUpUsername'] = createEndpoint(
    '/sign-up/username',
    { method: 'POST', body: signUpBody },
    async (ctx): Promise<SignUpResult> => {
      requirePasswords(ctx)
      const { context, body } = ctx
      if (settings.disableSignUp || context.resolved.emailAndPassword.disableSignUp)
        throw new AuthwardError('FEATURE_DISABLED')
      const callbackURL = checkCallbackURL(ctx, body.callbackURL)
      const email = emailFor(settings, body.email)
      const extra = readAdditionalInput(context, body as unknown as Record<string, unknown>)
      const claimed = await claimUsername(context, settings, body.username)
      return orTaken(
        registerWithPassword(ctx, {
          name: body.name ?? claimed.displayUsername,
          email,
          password: body.password,
          image: body.image,
          callbackURL,
          extra: { ...extra, ...claimed },
          hints: [claimed.username],
          onHiddenConflict: () => holdName(context, claimed.username, null),
        }),
      )
    },
  )

  /**
   * Signs in with a username and password. An unknown name and a wrong password give the same
   * answer after the same work, and repeated failures lock the name as they lock an email.
   */
  const signInUsername: UsernameEndpoints['signInUsername'] = createEndpoint(
    '/sign-in/username',
    { method: 'POST', body: signInBody },
    async (ctx): Promise<SessionData | SignInChallenge> => {
      requirePasswords(ctx)
      const { context, body } = ctx
      const callbackURL = checkCallbackURL(ctx, body.callbackURL)
      const method = 'username'
      const identifier = `username:${settings.normalize(body.username)}`
      const user = await checkPasswordSignIn(ctx, {
        identifier,
        password: body.password,
        method,
        findUser: () => findUserByUsername(context, settings, body.username),
        detail: { username: settings.normalize(body.username) },
      })
      if (!user) throw pluginError('INVALID_USERNAME_OR_PASSWORD')
      if (context.resolved.emailAndPassword.requireEmailVerification && !user.emailVerified) {
        if (context.resolved.emailVerification.sendOnSignIn)
          await sendVerification(ctx, user, { callbackURL })
        throw new AuthwardError('EMAIL_NOT_VERIFIED')
      }
      return finishPasswordSignIn(ctx, user, { identifier, method })
    },
  )

  /** Says whether a username is free, and why not. Off with `availability: false`. */
  const isUsernameAvailable: UsernameEndpoints['isUsernameAvailable'] = createEndpoint(
    '/username/available',
    { method: 'POST', body: usernameBody },
    async (ctx): Promise<UsernameAvailability> => {
      if (!settings.availability) throw new AuthwardError('FEATURE_DISABLED')
      const reason = await usernameProblem(ctx.context, settings, ctx.body.username)
      return reason ? { available: false, reason } : { available: true }
    },
  )

  /**
   * Sets or changes the signed-in user's username. Needs the current password or a fresh
   * session. The old name stays unavailable to others for `releaseAfterDays`.
   */
  const changeUsername: UsernameEndpoints['changeUsername'] = createEndpoint(
    '/username/change',
    { method: 'POST', stepUp: true, body: changeBody },
    async (ctx): Promise<ChangeUsernameResult> => {
      const { context, body } = ctx
      const { user, session } = await requireSession(ctx)
      await confirmIdentity(ctx, session, body.password)
      const claimed = await claimUsername(context, settings, body.username, user.id)
      const old = (user as UsernameUser).username ?? null
      const byId = [{ field: 'id', value: user.id }]
      const updated = await orTaken(context.store.update('user', byId, claimed))
      if (!updated) throw new AuthwardError('UNAUTHORIZED')
      if (old !== null && old !== claimed.username)
        await holdName(context, old, user.id, settings.releaseAfterDays)
      await emitEvent(ctx, {
        type: 'username.changed',
        userId: user.id,
        sessionId: session.id,
        detail: { from: old, to: claimed.username },
      })
      return claimed
    },
  )

  return { signUpUsername, signInUsername, isUsernameAvailable, changeUsername }
}
