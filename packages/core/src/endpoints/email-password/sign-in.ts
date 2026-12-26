import { findUserByEmail } from '../../credentials/accounts'
import { sendVerification } from '../../credentials/notify'
import { AuthwardError } from '../../domain/errors'
import { checkCallbackURL } from '../../http/callback-url'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import type { SessionData } from '../../session/session-data'
import { checkPasswordSignIn, finishPasswordSignIn } from '../../sign-in/password-sign-in'
import type { SignInChallenge } from '../../sign-in/types'
import { rememberLinkRequest } from './email-link'
import { requireEmailPassword } from './guards'
import { signInBody } from './schemas'

/**
 * `POST /sign-in/email`: signs in with an email and password. A wrong password and an
 * unknown email give the same error after the same work. Repeated wrong passwords lock
 * the email for a while, except on a device that signed in with it before, which has its own
 * count. A hash made with older settings is upgraded on the way in. Plugins may answer with a
 * challenge instead of a session, or block the sign-in.
 */
export const signInEmail: Endpoint<
  '/sign-in/email',
  'POST',
  typeof signInBody,
  undefined,
  SessionData | SignInChallenge
> = createEndpoint(
  '/sign-in/email',
  { method: 'POST', body: signInBody },
  async (ctx): Promise<SessionData | SignInChallenge> => {
    const { context, body } = ctx
    requireEmailPassword(context)
    const callbackURL = checkCallbackURL(ctx, body.callbackURL)
    const user = await checkPasswordSignIn(ctx, {
      identifier: body.email,
      password: body.password,
      method: 'email-password',
      findUser: () => findUserByEmail(context.store, body.email),
      detail: { email: body.email },
    })
    if (!user) throw new AuthwardError('INVALID_EMAIL_OR_PASSWORD')
    if (context.resolved.emailAndPassword.requireEmailVerification && !user.emailVerified) {
      if (context.resolved.emailVerification.sendOnSignIn) {
        await rememberLinkRequest(ctx, user.email)
        await sendVerification(ctx, user, { callbackURL })
      }
      throw new AuthwardError('EMAIL_NOT_VERIFIED')
    }
    return finishPasswordSignIn(ctx, user, { identifier: body.email, method: 'email-password' })
  },
)
