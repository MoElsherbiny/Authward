import { findUserById } from '../../credentials/accounts'
import { deleteUserData } from '../../credentials/delete-user'
import { deliver } from '../../credentials/notify'
import { scheduleDeletion } from '../../credentials/scheduled-delete'
import type { User } from '../../domain/models'
import { authUrl, checkCallbackURL, type UrlContext } from '../../http/callback-url'
import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type Redirect,
} from '../../http/endpoint'
import { requireSession } from '../../session/current-session'
import { type CookieContext, clearSessionCookies } from '../../session/session-cookies'
import { consumeToken, issueToken, peekToken } from '../../verification/tokens'
import {
  confirmEmailLink,
  type EmailLinkResult,
  type EmailLinkSteps,
  openEmailLink,
} from './email-link'
import {
  confirmIdentity,
  type DeleteUserResult,
  type DeletionOutcome,
  done,
  requireFeature,
  type StatusResult,
} from './guards'
import { deleteUserBody, tokenQuery } from './schemas'

const DELETE_LINK_SECONDS = 3600

/** Removes the user now, or schedules removal when a grace period is set. */
async function removeUser(ctx: UrlContext & CookieContext, user: User): Promise<DeletionOutcome> {
  const scheduled = ctx.context.resolved.deleteGracePeriod > 0
  if (scheduled) await scheduleDeletion(ctx, user)
  else await deleteUserData(ctx, user)
  clearSessionCookies(ctx)
  return scheduled ? 'scheduled' : 'deleted'
}

/**
 * `POST /delete-user`: deletes the signed-in user. It needs the current password or a fresh
 * session. With `sendDeleteAccountVerification` set, it then emails a confirmation link.
 * Otherwise it deletes at once, or after `gracePeriod` when that is set. `outcome` in the
 * answer says which of these happened.
 */
export const deleteUser: Endpoint<
  '/delete-user',
  'POST',
  typeof deleteUserBody,
  undefined,
  DeleteUserResult
> = createEndpoint(
  '/delete-user',
  { method: 'POST', stepUp: true, body: deleteUserBody },
  async (ctx): Promise<DeleteUserResult> => {
    const { context, body } = ctx
    requireFeature(context.resolved.deleteUserEnabled)
    const { user, session } = await requireSession(ctx)
    const callbackURL = checkCallbackURL(ctx, body.callbackURL)
    const send = context.options.user?.deleteUser?.sendDeleteAccountVerification
    await confirmIdentity(ctx, session, body.password)
    if (send) {
      const token = await issueToken(context, 'delete-user', user.id, DELETE_LINK_SECONDS)
      const url = authUrl(ctx, '/delete-user/callback', { token, callbackURL })
      await deliver(ctx, 'sendDeleteAccountVerification', send, { user, url, token })
      return { ...done, outcome: 'email-sent' }
    }
    return { ...done, outcome: await removeUser(ctx, user) }
  },
)

async function userOf(ctx: EndpointContext, userId: string | null): Promise<User | null> {
  return userId === null ? null : findUserById(ctx.context.store, userId)
}

const stepsFor = (ctx: EndpointContext): EmailLinkSteps => ({
  path: '/delete-user/callback',
  peek: async (token) => {
    const user = await userOf(ctx, await peekToken(ctx.context, 'delete-user', token))
    return user && { action: 'delete-user', user }
  },
  act: async (token) => {
    const user = await userOf(ctx, await consumeToken(ctx.context, 'delete-user', token))
    if (user) await removeUser(ctx, user)
    return user !== null
  },
})

/**
 * `GET /delete-user/callback`: the link in account deletion emails. Opened in a browser that
 * is not signed in as the user, it shows a page that asks first. The token works once. It
 * redirects to `callbackURL` when given, with `?error=INVALID_TOKEN` on a bad link.
 */
export const deleteUserCallback: Endpoint<
  '/delete-user/callback',
  'GET',
  undefined,
  typeof tokenQuery,
  EmailLinkResult
> = createEndpoint(
  '/delete-user/callback',
  { method: 'GET', blockImpersonation: true, query: tokenQuery },
  async (ctx): Promise<EmailLinkResult> => {
    requireFeature(ctx.context.resolved.deleteUserEnabled)
    return openEmailLink(
      ctx,
      stepsFor(ctx),
      ctx.query,
      checkCallbackURL(ctx, ctx.query.callbackURL),
    )
  },
)

/** `POST /delete-user/callback`: deletes the account after the person confirmed it. */
export const deleteUserCallbackPost: Endpoint<
  '/delete-user/callback',
  'POST',
  typeof tokenQuery,
  undefined,
  StatusResult | Redirect
> = createEndpoint(
  '/delete-user/callback',
  { method: 'POST', blockImpersonation: true, body: tokenQuery },
  async (ctx): Promise<StatusResult | Redirect> => {
    requireFeature(ctx.context.resolved.deleteUserEnabled)
    return confirmEmailLink(
      ctx,
      stepsFor(ctx),
      ctx.body,
      checkCallbackURL(ctx, ctx.body.callbackURL),
    )
  },
)
