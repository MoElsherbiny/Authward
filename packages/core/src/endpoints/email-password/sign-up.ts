import { readAdditionalInput } from '../../credentials/additional-input'
import { registerWithPassword, type SignUpResult } from '../../credentials/register'
import { AuthwardError } from '../../domain/errors'
import { checkCallbackURL } from '../../http/callback-url'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { requireEmailPassword } from './guards'
import { signUpBody } from './schemas'

export type { SignUpResult }

/**
 * `POST /sign-up/email`: creates a user with a password. The password must pass every
 * configured check. With `requireEmailVerification`, a verification email is sent and
 * nobody is signed in until the email is verified.
 */
export const signUpEmail: Endpoint<
  '/sign-up/email',
  'POST',
  typeof signUpBody,
  undefined,
  SignUpResult
> = createEndpoint(
  '/sign-up/email',
  { method: 'POST', body: signUpBody },
  async (ctx): Promise<SignUpResult> => {
    const { context, body } = ctx
    requireEmailPassword(context)
    if (context.resolved.emailAndPassword.disableSignUp) throw new AuthwardError('FEATURE_DISABLED')
    const callbackURL = checkCallbackURL(ctx, body.callbackURL)
    const extra = readAdditionalInput(context, body as unknown as Record<string, unknown>)
    const { name, email, password, image } = body
    return registerWithPassword(ctx, { name, email, password, image, callbackURL, extra })
  },
)
