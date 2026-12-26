import { findUserByEmail } from '../../credentials/accounts'
import { notifySecurity, sendVerification } from '../../credentials/notify'
import { AuthwardError } from '../../domain/errors'
import { checkCallbackURL } from '../../http/callback-url'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { requireSession } from '../../session/current-session'
import { applyNewEmail, sendChangeConfirmation } from './change-email-confirm'
import { confirmIdentity, done, requireFeature, type StatusResult } from './guards'
import { changeEmailBody } from './schemas'

/**
 * `POST /change-email`: changes the signed-in user's email. It needs the current
 * password or a fresh session. With `sendChangeEmailConfirmation` set and a verified
 * email, the current address must approve the change first. With `sendVerificationEmail` set,
 * the change waits until the new address is verified; otherwise it applies at once and the email is
 * marked unverified. The old address is told either way. A new address that already
 * has an account gives the same answer, and nothing changes.
 */
export const changeEmail: Endpoint<
  '/change-email',
  'POST',
  typeof changeEmailBody,
  undefined,
  StatusResult
> = createEndpoint(
  '/change-email',
  { method: 'POST', stepUp: true, body: changeEmailBody },
  async (ctx): Promise<StatusResult> => {
    const { context, body } = ctx
    requireFeature(context.resolved.changeEmailEnabled)
    const { user, session } = await requireSession(ctx)
    if (body.newEmail === user.email)
      throw new AuthwardError('BAD_REQUEST', { message: 'The new email is the current one.' })
    const callbackURL = checkCallbackURL(ctx, body.callbackURL)
    await confirmIdentity(ctx, session, body.password)
    if (await findUserByEmail(context.store, body.newEmail)) return done
    if (context.options.user?.changeEmail?.sendChangeEmailConfirmation && user.emailVerified) {
      await sendChangeConfirmation(ctx, user, body.newEmail, callbackURL)
      await notifySecurity(ctx, user, 'email-change-requested', body.newEmail)
      return done
    }
    if (context.options.emailVerification?.sendVerificationEmail) {
      await sendVerification(ctx, user, { callbackURL, newEmail: body.newEmail })
      await notifySecurity(ctx, user, 'email-change-requested', body.newEmail)
      return done
    }
    await applyNewEmail(ctx, user, body.newEmail, false)
    return done
  },
)
