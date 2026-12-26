import { AuthwardError } from '../domain/errors'
import type { User } from '../domain/models'
import { emitEvent } from '../events/emit'
import type { EndpointContext } from '../http/endpoint'
import type { AuthPlugin } from '../plugins/types'
import { clientIpOf, getUserAgent } from '../session/client-ip'
import { toSessionData } from '../session/current-session'
import { clearSessionCookies } from '../session/session-cookies'
import type { SessionData } from '../session/session-data'
import { startSession } from '../session/start-session'
import { consumePendingSignIn, createPendingSignIn } from './pending'
import type {
  SignInAttempt,
  SignInChallenge,
  SignInDecision,
  SignInMethod,
  SignInSuccess,
} from './types'

type AnyUser = User & Record<string, unknown>
const RANK = { allow: 0, challenge: 1, block: 2 } as const

const gates = (ctx: EndpointContext): AuthPlugin[] =>
  ctx.context.resolved.plugins.filter((plugin) => plugin.signIn)

function newAttempt(ctx: EndpointContext, user: AnyUser, method: SignInMethod): SignInAttempt {
  return {
    user,
    method,
    ipAddress: clientIpOf(ctx),
    userAgent: getUserAgent(ctx.headers),
    facts: {},
  }
}

async function decide(ctx: EndpointContext, attempt: SignInAttempt): Promise<SignInDecision> {
  for (const plugin of gates(ctx)) await plugin.signIn?.inspect?.(attempt, ctx)
  let decision: SignInDecision = { action: 'allow' }
  for (const plugin of gates(ctx)) {
    const answer = await plugin.signIn?.assess?.(attempt, ctx)
    if (answer && RANK[answer.action] > RANK[decision.action]) decision = answer
  }
  return decision
}

async function challengeMethods(
  ctx: EndpointContext,
  user: AnyUser,
  first: SignInMethod,
): Promise<string[]> {
  const methods: string[] = []
  for (const plugin of gates(ctx))
    for (const method of (await plugin.signIn?.challengeMethods?.(user, ctx, first)) ?? [])
      if (!methods.includes(method)) methods.push(method)
  return methods
}

/**
 * Runs one plugin's `onSuccess`. The user has already proven who they are, so a failure here
 * is logged and skipped, unless the plugin says the sign-in must not go on without it.
 */
async function runOnSuccess(
  ctx: EndpointContext,
  plugin: AuthPlugin,
  success: SignInSuccess,
): Promise<void> {
  try {
    await plugin.signIn?.onSuccess?.(success, ctx)
  } catch (error) {
    if (plugin.signIn?.onSuccessRequired !== true) {
      ctx.context.logger.error(`The onSuccess hook of the "${plugin.id}" plugin failed.`, error)
      return
    }
    await ctx.context.sessions.revoke(success.session)
    clearSessionCookies(ctx)
    throw error
  }
}

/**
 * Whether every plugin lets this user have a session, read fresh from the database. False for
 * a user who is gone, banned or turned off by their company's directory.
 */
export async function mayHoldSession(
  ctx: Pick<EndpointContext, 'context'>,
  userId: string,
): Promise<boolean> {
  const checks = ctx.context.resolved.plugins.flatMap(({ signIn }) => signIn?.mayHoldSession ?? [])
  if (checks.length === 0) return true
  const user = await ctx.context.store.findOne<AnyUser>('user', [{ field: 'id', value: userId }])
  if (!user) return false
  for (const check of checks) if (!(await check(user, ctx))) return false
  return true
}

async function begin(ctx: EndpointContext, attempt: SignInAttempt): Promise<SessionData> {
  const session = await startSession(ctx, attempt.user.id)
  // The first factor can take a while. Someone banned meanwhile must not keep this session.
  if (!(await mayHoldSession(ctx, attempt.user.id))) {
    await ctx.context.sessions.revoke(session)
    clearSessionCookies(ctx)
    return block(ctx, attempt, { reason: 'access-ended' })
  }
  const passed = attempt.facts.challengePassed
  const success = {
    ...attempt,
    session,
    challengePassed: typeof passed === 'string' ? passed : null,
  }
  for (const plugin of gates(ctx)) await runOnSuccess(ctx, plugin, success)
  await emitEvent(ctx, {
    type: 'sign-in.succeeded',
    userId: attempt.user.id,
    sessionId: session.id,
    detail: { ...attempt.facts, method: attempt.method },
  })
  return toSessionData(ctx.context.schema, session, attempt.user)
}

async function block(
  ctx: EndpointContext,
  attempt: SignInAttempt,
  { reason, error }: { readonly reason?: string; readonly error?: AuthwardError } = {},
): Promise<never> {
  await emitEvent(ctx, {
    type: 'sign-in.blocked',
    userId: attempt.user.id,
    detail: { method: attempt.method, ...(reason ? { reason } : {}), ...attempt.facts },
  })
  throw error ?? new AuthwardError('SIGN_IN_BLOCKED')
}

/**
 * Finishes a sign-in after the first factor passed. Plugins with a `signIn` gate assess it
 * in order and the strictest answer wins: start a session, ask for a second check, or block.
 * @param facts what the first factor proved, such as `{ multiFactor: true }` for a passkey
 * checked with the user's PIN or fingerprint
 * @throws AuthwardError SIGN_IN_BLOCKED
 */
export async function completeSignIn(
  ctx: EndpointContext,
  user: AnyUser,
  method: SignInMethod,
  facts: Readonly<Record<string, unknown>> = {},
): Promise<SessionData | SignInChallenge> {
  const attempt = newAttempt(ctx, user, method)
  Object.assign(attempt.facts, facts)
  const decision = await decide(ctx, attempt)
  if (decision.action === 'allow') return begin(ctx, attempt)
  if (decision.action === 'block') return block(ctx, attempt, decision)
  const methods = await challengeMethods(ctx, user, method)
  const first = methods[0]
  if (!first) return block(ctx, attempt, { reason: decision.reason ?? 'no-challenge-method' })
  await createPendingSignIn(ctx, user.id, method)
  for (const plugin of gates(ctx)) await plugin.signIn?.onChallenge?.({ ...attempt, methods }, ctx)
  await emitEvent(ctx, {
    type: 'sign-in.challenged',
    userId: user.id,
    detail: {
      method,
      methods,
      ...(decision.reason ? { reason: decision.reason } : {}),
      ...attempt.facts,
    },
  })
  return { challenge: first, methods }
}

/**
 * Refuses a user whom a plugin blocks, such as a banned one, without asking for a challenge.
 * For steps that finish a sign-in which already passed {@link completeSignIn}, like trading
 * a one-time code for a session.
 * @throws AuthwardError SIGN_IN_BLOCKED
 */
export async function assertNotBlocked(
  ctx: EndpointContext,
  user: AnyUser,
  method: SignInMethod,
): Promise<void> {
  const attempt = newAttempt(ctx, user, method)
  const decision = await decide(ctx, attempt)
  if (decision.action === 'block') await block(ctx, attempt, decision)
}

/**
 * Starts the session for a pending sign-in once a plugin has checked the second factor.
 * Plugins call this from their verify endpoints.
 * @param passed the challenge method that passed, such as `totp`
 * @param facts extra facts for `onSuccess`, such as `{ trustDevice: true }`
 */
export async function finishChallenge(
  ctx: EndpointContext,
  passed: string,
  facts: Readonly<Record<string, unknown>> = {},
): Promise<SessionData> {
  const pending = await consumePendingSignIn(ctx)
  const user = await ctx.context.store.findOne<AnyUser>('user', [
    { field: 'id', value: pending.userId },
  ])
  if (!user) throw new AuthwardError('CHALLENGE_REQUIRED')
  const attempt = newAttempt(ctx, user, pending.method)
  Object.assign(attempt.facts, facts, { challengePassed: passed })
  const decision = await decide(ctx, attempt)
  if (decision.action === 'block') return block(ctx, attempt, decision)
  return begin(ctx, attempt)
}
