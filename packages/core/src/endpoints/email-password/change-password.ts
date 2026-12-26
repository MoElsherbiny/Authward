import { recentHashes, savePasswordHash } from '../../credentials/accounts'
import { notifySecurity } from '../../credentials/notify'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { checkNewPassword } from '../../password/check-new-password'
import { requireSession } from '../../session/current-session'
import { rotateSession } from '../../session/start-session'
import { revokeUserTokens } from '../../verification/user-tokens'
import {
  checkCurrentPassword,
  done,
  passwordHints,
  requireEmailPassword,
  type StatusResult,
} from './guards'
import { changePasswordBody } from './schemas'

/**
 * `POST /change-password`: changes the signed-in user's password after checking the
 * current one. Links and unfinished sign-ins asked for earlier stop working. This session gets a new token, so a stolen copy of the old one stops
 * working. `revokeOtherSessions: true` signs out every other device too.
 */
export const changePassword: Endpoint<
  '/change-password',
  'POST',
  typeof changePasswordBody,
  undefined,
  StatusResult
> = createEndpoint(
  '/change-password',
  { method: 'POST', stepUp: true, body: changePasswordBody },
  async (ctx): Promise<StatusResult> => {
    const { context, body } = ctx
    requireEmailPassword(context)
    const { user, session } = await requireSession(ctx)
    const account = await checkCurrentPassword(ctx, session, body.currentPassword)
    await checkNewPassword(context, body.newPassword, {
      field: 'newPassword',
      hints: passwordHints(context, user),
      history: recentHashes(account),
    })
    const passwordHash = await context.resolved.emailAndPassword.hasher.hash(body.newPassword)
    await savePasswordHash(context, account, passwordHash)
    await revokeUserTokens(context.store, user.id)
    if (body.revokeOtherSessions) await context.sessions.revokeForUser(user.id, session.id)
    await rotateSession(ctx, session.id)
    await notifySecurity(ctx, user, 'password-changed')
    return done
  },
)
