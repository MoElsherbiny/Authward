import { findUserByEmail, findUserById } from '../../credentials/accounts'
import { deliver, notifySecurity, sendVerification } from '../../credentials/notify'
import type { User } from '../../domain/models'
import { authUrl, checkCallbackURL, type UrlContext } from '../../http/callback-url'
import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type Redirect,
} from '../../http/endpoint'
import { consumeToken, issueToken, peekToken } from '../../verification/tokens'
import {
  changeStillApplies,
  emailChangeSubject,
  readEmailChange,
  revokeUserTokens,
} from '../../verification/user-tokens'
import {
  confirmEmailLink,
  type EmailLinkResult,
  type EmailLinkSteps,
  openEmailLink,
} from './email-link'
import { requireFeature, type StatusResult } from './guards'
import { tokenQuery } from './schemas'

const PURPOSE = 'confirm-email-change'
const PATH = '/change-email/confirm'

/** Sends the confirmation link to the user's current address. */
export async function sendChangeConfirmation(
  ctx: UrlContext,
  user: User,
  newEmail: string,
  callbackURL: string | undefined,
): Promise<void> {
  const send = ctx.context.options.user?.changeEmail?.sendChangeEmailConfirmation
  const { expiresIn } = ctx.context.resolved.emailVerification
  const subject = await emailChangeSubject(user, newEmail)
  const token = await issueToken(ctx.context, PURPOSE, subject, expiresIn)
  const url = authUrl(ctx, PATH, { token, callbackURL })
  await deliver(ctx, 'sendChangeEmailConfirmation', send, { user, url, token, newEmail })
}

/** Reads the change a link is for, while the account still has the address it was asked from. */
async function pendingChange(ctx: EndpointContext, subject: string | null) {
  const change = subject === null ? null : readEmailChange(subject)
  const user = change && (await findUserById(ctx.context.store, change.userId))
  if (!change || !user || !(await changeStillApplies(change, user.email))) return null
  return { user, newEmail: change.newEmail }
}

/** Goes on with a change the current address approved. @returns false for a stale link */
async function approve(ctx: EndpointContext, token: string, callbackURL?: string) {
  const { store, options } = ctx.context
  const found = await pendingChange(ctx, await consumeToken(ctx.context, PURPOSE, token))
  if (!found) return false
  const { user, newEmail } = found
  // A new address taken meanwhile ends here with the same answer, so nothing leaks.
  if (await findUserByEmail(store, newEmail)) return true
  if (options.emailVerification?.sendVerificationEmail) {
    await sendVerification(ctx, user, { callbackURL, newEmail })
    return true
  }
  await applyNewEmail(ctx, user, newEmail, false)
  return true
}

/** Saves a new address, cancels every earlier link, and tells the old address. */
export async function applyNewEmail(
  ctx: EndpointContext,
  user: User,
  email: string,
  emailVerified: boolean,
): Promise<(User & Record<string, unknown>) | null> {
  const { store } = ctx.context
  const updated = await store.update<User & Record<string, unknown>>(
    'user',
    [{ field: 'id', value: user.id }],
    { email, emailVerified },
  )
  if (!updated) return null
  await revokeUserTokens(store, user.id)
  await notifySecurity(ctx, user, 'email-changed', email)
  return updated
}

const stepsFor = (ctx: EndpointContext): EmailLinkSteps => ({
  path: PATH,
  peek: async (token) => {
    const found = await pendingChange(ctx, await peekToken(ctx.context, PURPOSE, token))
    return found && { action: 'confirm-email-change', user: found.user }
  },
  act: (token, callbackURL) => approve(ctx, token, callbackURL),
})

/**
 * `GET /change-email/confirm`: the link sent to the current address. Opened in a browser that
 * is not signed in as the user, it shows a page that asks first. The link works once. The new
 * address then gets its own verification link, or the change applies when none is set up. It
 * redirects to `callbackURL` when given, with `?error=INVALID_TOKEN` on a bad link.
 */
export const confirmEmailChange: Endpoint<
  '/change-email/confirm',
  'GET',
  undefined,
  typeof tokenQuery,
  EmailLinkResult
> = createEndpoint(
  '/change-email/confirm',
  { method: 'GET', blockImpersonation: true, query: tokenQuery },
  async (ctx): Promise<EmailLinkResult> => {
    requireFeature(ctx.context.resolved.changeEmailEnabled)
    return openEmailLink(
      ctx,
      stepsFor(ctx),
      ctx.query,
      checkCallbackURL(ctx, ctx.query.callbackURL),
    )
  },
)

/** `POST /change-email/confirm`: approves the change after the person confirmed it. */
export const confirmEmailChangePost: Endpoint<
  '/change-email/confirm',
  'POST',
  typeof tokenQuery,
  undefined,
  StatusResult | Redirect
> = createEndpoint(
  '/change-email/confirm',
  { method: 'POST', blockImpersonation: true, body: tokenQuery },
  async (ctx): Promise<StatusResult | Redirect> => {
    requireFeature(ctx.context.resolved.changeEmailEnabled)
    return confirmEmailLink(
      ctx,
      stepsFor(ctx),
      ctx.body,
      checkCallbackURL(ctx, ctx.body.callbackURL),
    )
  },
)
