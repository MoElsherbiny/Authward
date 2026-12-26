import {
  createCredentialAccount,
  findCredentialAccount,
  findUserByEmail,
  findUserById,
  recentHashes,
  savePasswordHash,
} from '../../credentials/accounts'
import { deliver, notifySecurity } from '../../credentials/notify'
import { pretendToSend } from '../../credentials/send-timing'
import { claimUnverifiedUser } from '../../credentials/unproven'
import { AuthwardError } from '../../domain/errors'
import type { User } from '../../domain/models'
import { authUrl, checkCallbackURL, withQuery } from '../../http/callback-url'
import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type Redirect,
} from '../../http/endpoint'
import { checkNewPassword } from '../../password/check-new-password'
import { rememberDevice } from '../../sign-in/known-device'
import { clearFailedSignIns, mayEmail } from '../../sign-in/lockout'
import { consumeToken, issueToken, peekToken } from '../../verification/tokens'
import { revokeUserTokens } from '../../verification/user-tokens'
import {
  done,
  passwordHints,
  requireEmailPassword,
  requireFeature,
  type StatusResult,
} from './guards'
import { requestResetBody, resetCallbackQuery, resetPasswordBody } from './schemas'

/** Earlier reset links that keep working, so asking again can't cancel the owner's link. */
const EARLIER_LINKS = 2

/**
 * `POST /request-password-reset`: emails a reset link through `sendResetPassword`.
 * The answer is the same whether or not the email has an account. One address gets at most
 * five emails in 15 minutes, and its last three links work until one is used.
 */
export const requestPasswordReset: Endpoint<
  '/request-password-reset',
  'POST',
  typeof requestResetBody,
  undefined,
  StatusResult
> = createEndpoint(
  '/request-password-reset',
  { method: 'POST', body: requestResetBody },
  async (ctx): Promise<StatusResult> => {
    const { context, body } = ctx
    requireEmailPassword(context)
    const send = context.options.emailAndPassword?.sendResetPassword
    requireFeature(send)
    const redirectTo = checkCallbackURL(ctx, body.redirectTo)
    const user = await findUserByEmail(context.store, body.email)
    if (!(await mayEmail(context, 'reset-password', body.email))) return done
    if (!user) {
      await pretendToSend(ctx, send)
      return done
    }
    const expiresIn = context.resolved.emailAndPassword.resetPasswordTokenExpiresIn
    const token = await issueToken(context, 'reset-password', user.id, expiresIn, EARLIER_LINKS)
    const url = authUrl(ctx, `/reset-password/${token}`, { callbackURL: redirectTo })
    await deliver(ctx, 'sendResetPassword', send, { user, url, token })
    return done
  },
)

/**
 * `GET /reset-password/:token`: the link in reset emails. It checks the token without
 * using it, then redirects to `callbackURL?token=…` so the app can show a new password
 * form, or to `callbackURL?error=INVALID_TOKEN`.
 */
export const resetPasswordCallback: Endpoint<
  '/reset-password/:token',
  'GET',
  undefined,
  typeof resetCallbackQuery,
  Redirect
> = createEndpoint(
  '/reset-password/:token',
  { method: 'GET', query: resetCallbackQuery },
  async (ctx): Promise<Redirect> => {
    const callbackURL = checkCallbackURL(ctx, ctx.query.callbackURL) ?? '/'
    const token = ctx.params.token ?? ''
    const valid = await peekToken(ctx.context, 'reset-password', token)
    return ctx.redirect(withQuery(callbackURL, valid ? { token } : { error: 'INVALID_TOKEN' }))
  },
)

/**
 * `POST /reset-password`: sets a new password with a reset token. The token works once.
 * Every session of the user ends unless `revokeSessionsOnPasswordReset` is false.
 */
export const resetPassword: Endpoint<
  '/reset-password',
  'POST',
  typeof resetPasswordBody,
  undefined,
  StatusResult
> = createEndpoint(
  '/reset-password',
  { method: 'POST', body: resetPasswordBody },
  async (ctx): Promise<StatusResult> => {
    const { context, body } = ctx
    requireEmailPassword(context)
    const userId = await peekToken(context, 'reset-password', body.token)
    const user = userId === null ? null : await findUserById(context.store, userId)
    if (!user) throw new AuthwardError('INVALID_TOKEN')
    await applyPasswordReset(ctx, user, body.newPassword, async () => {
      if ((await consumeToken(context, 'reset-password', body.token)) !== user.id) return false
      // The link reached the inbox, so it proves the email too.
      if (!user.emailVerified) await claimUnverifiedUser(ctx, user)
      return true
    })
    return done
  },
)

/** Options for {@link applyPasswordReset}. */
export interface PasswordResetOptions {
  /** Who triggered the reset, such as an admin setting a user's password. */
  readonly actorId?: string | undefined
  /** Whether to remember the caller's device for the target email. Default true. */
  readonly rememberDevice?: boolean | undefined
}

/**
 * Sets a new password after the user proved they own the account, by a reset link or a
 * code. The password is checked first, then `useProof` uses up the proof, so a weak
 * password doesn't burn the link. A lockout on the email ends, and every other link or
 * unfinished sign-in of the account stops working. Plugins such as `emailOtp`
 * call this too.
 * @throws AuthwardError PASSWORD_TOO_WEAK and the other password errors, or INVALID_TOKEN
 *   when `useProof` answers false
 */
export async function applyPasswordReset(
  ctx: EndpointContext,
  user: User & Record<string, unknown>,
  newPassword: string,
  useProof: () => Promise<boolean>,
  options?: PasswordResetOptions,
): Promise<void> {
  const { context } = ctx
  const account = await findCredentialAccount(context.store, user.id)
  await checkNewPassword(context, newPassword, {
    field: 'newPassword',
    hints: passwordHints(context, user),
    history: recentHashes(account),
  })
  if (!(await useProof())) throw new AuthwardError('INVALID_TOKEN')
  const passwordHash = await context.resolved.emailAndPassword.hasher.hash(newPassword)
  // Proving the email may have removed the account that was there before.
  const current = account && (await findCredentialAccount(context.store, user.id))
  if (current) await savePasswordHash(context, current, passwordHash)
  else await createCredentialAccount(context.store, user.id, passwordHash)
  if (context.resolved.emailAndPassword.revokeSessionsOnPasswordReset)
    await context.sessions.revokeForUser(user.id)
  await revokeUserTokens(context.store, user.id)
  await clearFailedSignIns(context, user.email)
  if (options?.rememberDevice !== false) await rememberDevice(ctx, user.email)
  await notifySecurity(ctx, user, 'password-reset', undefined, { actorId: options?.actorId })
}
