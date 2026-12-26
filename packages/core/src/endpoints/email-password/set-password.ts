import { createCredentialAccount, findCredentialAccount } from '../../credentials/accounts'
import { notifySecurity } from '../../credentials/notify'
import { requireRecentIdentity } from '../../credentials/recent-identity'
import { AuthwardError } from '../../domain/errors'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { checkNewPassword } from '../../password/check-new-password'
import { requireSession } from '../../session/current-session'
import { done, passwordHints, requireEmailPassword, type StatusResult } from './guards'
import { setPasswordBody } from './schemas'

/**
 * `POST /set-password`: gives a signed-in user without a password their first one, such as
 * after a social or passkey sign-up. It needs a recent sign-in, or a second factor for users
 * who have one, because a password is a new way into the account. Users who already have a
 * password change it with `/change-password`.
 * @throws AuthwardError PASSWORD_ALREADY_SET, SESSION_NOT_FRESH or STEP_UP_REQUIRED
 */
export const setPassword: Endpoint<
  '/set-password',
  'POST',
  typeof setPasswordBody,
  undefined,
  StatusResult
> = createEndpoint(
  '/set-password',
  { method: 'POST', stepUp: true, body: setPasswordBody },
  async (ctx): Promise<StatusResult> => {
    const { context, body } = ctx
    requireEmailPassword(context)
    const current = await requireSession(ctx)
    await requireRecentIdentity(ctx, current)
    const { user } = current
    const account = await findCredentialAccount(context.store, user.id)
    if (account?.passwordHash) throw new AuthwardError('PASSWORD_ALREADY_SET')
    await checkNewPassword(context, body.newPassword, {
      field: 'newPassword',
      hints: passwordHints(context, user),
      history: [],
    })
    const passwordHash = await context.resolved.emailAndPassword.hasher.hash(body.newPassword)
    await createCredentialAccount(context.store, user.id, passwordHash)
    await notifySecurity(ctx, user, 'password-changed')
    return done
  },
)
