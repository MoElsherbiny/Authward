import { findUserByEmail, findUserById } from '../../credentials/accounts'
import { sendVerification } from '../../credentials/notify'
import { pretendToSend } from '../../credentials/send-timing'
import { AuthwardError } from '../../domain/errors'
import type { User } from '../../domain/models'
import { emitEvent } from '../../events/emit'
import { checkCallbackURL } from '../../http/callback-url'
import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type Redirect,
} from '../../http/endpoint'
import type { AuthContext } from '../../services/context'
import { getCurrentSession } from '../../session/current-session'
import { completeSignIn } from '../../sign-in/gate'
import { mayEmail } from '../../sign-in/lockout'
import { consumeToken, peekToken } from '../../verification/tokens'
import { changeStillApplies, readEmailChange } from '../../verification/user-tokens'
import { applyNewEmail } from './change-email-confirm'
import {
  confirmEmailLink,
  type EmailLinkResult,
  type EmailLinkSteps,
  type EmailLinkTarget,
  openEmailLink,
  rememberLinkRequest,
} from './email-link'
import { done, requireFeature, type StatusResult } from './guards'
import { sendVerificationBody, tokenQuery } from './schemas'

type UserRow = User & Record<string, unknown>

/**
 * `POST /send-verification-email`: sends a new verification link. The answer is the
 * same whether or not the email belongs to an unverified user.
 */
export const sendVerificationEmail: Endpoint<
  '/send-verification-email',
  'POST',
  typeof sendVerificationBody,
  undefined,
  StatusResult
> = createEndpoint(
  '/send-verification-email',
  { method: 'POST', body: sendVerificationBody },
  async (ctx): Promise<StatusResult> => {
    requireFeature(ctx.context.options.emailVerification?.sendVerificationEmail)
    const callbackURL = checkCallbackURL(ctx, ctx.body.callbackURL)
    const current = await getCurrentSession(ctx)
    const user = current?.user ?? (await findUserByEmail(ctx.context.store, ctx.body.email))
    await rememberLinkRequest(ctx, ctx.body.email)
    if (!(await mayEmail(ctx.context, 'verify-email', ctx.body.email))) return done
    if (user && !user.emailVerified && user.email === ctx.body.email)
      await sendVerification(ctx, user, { callbackURL })
    else await pretendToSend(ctx, ctx.context.options.emailVerification?.sendVerificationEmail)
    return done
  },
)

async function markVerified(context: AuthContext, userId: string): Promise<UserRow | null> {
  return context.store.update<UserRow>('user', [{ field: 'id', value: userId }], {
    emailVerified: true,
  })
}

/** Applies a confirmed email change. A new email taken meanwhile is refused. */
async function applyEmailChange(ctx: EndpointContext, subject: string): Promise<UserRow | null> {
  const change = readEmailChange(subject)
  const user = change && (await findUserById(ctx.context.store, change.userId))
  if (!user || !(await changeStillApplies(change, user.email))) return null
  if (await findUserByEmail(ctx.context.store, change.newEmail)) return null
  return applyNewEmail(ctx, user, change.newEmail, true)
}

async function verify(ctx: EndpointContext, token: string): Promise<UserRow | null> {
  const userId = await consumeToken(ctx.context, 'verify-email', token)
  if (userId !== null) {
    await emitEvent(ctx, { type: 'email.verified', userId })
    return markVerified(ctx.context, userId)
  }
  const change = await consumeToken(ctx.context, 'change-email', token)
  return change === null ? null : applyEmailChange(ctx, change)
}

async function peek(ctx: EndpointContext, token: string): Promise<EmailLinkTarget | null> {
  const { store } = ctx.context
  const userId = await peekToken(ctx.context, 'verify-email', token)
  if (userId !== null) {
    const user = await findUserById(store, userId)
    return user && { action: 'verify-email', user }
  }
  const subject = await peekToken(ctx.context, 'change-email', token)
  const change = subject === null ? null : readEmailChange(subject)
  const user = change && (await findUserById(store, change.userId))
  return user && { action: 'change-email', user }
}

/**
 * Signs the user in after a verified link through the sign-in gate, so a ban, a lockout or a
 * second factor still applies. A blocked or challenged sign-in leaves the email verified and
 * starts no session.
 */
async function autoSignIn(ctx: EndpointContext, user: UserRow): Promise<void> {
  try {
    await completeSignIn(ctx, user, 'email-link')
  } catch (error) {
    if (!(error instanceof AuthwardError && error.code === 'SIGN_IN_BLOCKED')) throw error
  }
}

const stepsFor = (ctx: EndpointContext): EmailLinkSteps => ({
  path: '/verify-email',
  peek: (token) => peek(ctx, token),
  act: async (token) => {
    const user = await verify(ctx, token)
    if (!user) return false
    if (ctx.context.resolved.emailVerification.autoSignIn && !(await getCurrentSession(ctx)))
      await autoSignIn(ctx, user)
    return true
  },
})

/**
 * `GET /verify-email`: the link in verification emails. It marks the email verified, or
 * applies a confirmed email change, then redirects to `callbackURL` when given, with
 * `?error=INVALID_TOKEN` when the link is bad or used. In a browser that did not ask for the
 * link, it shows a page that asks first, so a mail scanner can't verify an address.
 */
export const verifyEmail: Endpoint<
  '/verify-email',
  'GET',
  undefined,
  typeof tokenQuery,
  EmailLinkResult
> = createEndpoint(
  '/verify-email',
  { method: 'GET', blockImpersonation: true, query: tokenQuery },
  async (ctx): Promise<EmailLinkResult> =>
    openEmailLink(ctx, stepsFor(ctx), ctx.query, checkCallbackURL(ctx, ctx.query.callbackURL)),
)

/** `POST /verify-email`: verifies the email after the person confirmed it. */
export const verifyEmailPost: Endpoint<
  '/verify-email',
  'POST',
  typeof tokenQuery,
  undefined,
  StatusResult | Redirect
> = createEndpoint(
  '/verify-email',
  { method: 'POST', blockImpersonation: true, body: tokenQuery },
  async (ctx): Promise<StatusResult | Redirect> =>
    confirmEmailLink(ctx, stepsFor(ctx), ctx.body, checkCallbackURL(ctx, ctx.body.callbackURL)),
)
