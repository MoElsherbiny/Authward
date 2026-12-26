import type { AuthPlugin } from '@authward/core'
import { type AuthenticateEndpoints, authenticateEndpoints, passkeyChallenge } from './authenticate'
import { PASSKEY_ERROR_CODES } from './errors'
import { type ManageEndpoints, manageEndpoints } from './manage'
import { type RegisterEndpoints, registerEndpoints } from './register'
import { passkeySchema } from './schema'
import { resolvePasskey } from './service'
import { type SignUpEndpoints, signUpEndpoints } from './sign-up'
import { type SignalEndpoints, signalEndpoints } from './signals'
import type { PasskeyOptions } from './types'

/** Every passkey endpoint. */
export type PasskeyEndpoints = RegisterEndpoints &
  AuthenticateEndpoints &
  ManageEndpoints &
  SignUpEndpoints &
  SignalEndpoints

/**
 * Passkeys (WebAuthn): add them to an account, sign in with one, offer them in the browser's
 * autofill, use one as a second factor or to confirm a sensitive change, and rename or remove
 * them. With `signUp`, people can also make an account with an email link and a passkey. Built on SimpleWebAuthn. A passkey checked with a PIN, face or fingerprint counts as
 * two factors, so two-factor sign-in doesn't ask again.
 * @example
 * passkey({ rpName: 'Acme' })
 */
export function passkey(options: PasskeyOptions = {}): AuthPlugin<PasskeyEndpoints> {
  const settings = resolvePasskey(options)
  return {
    id: 'passkey',
    schema: passkeySchema,
    credentials: { models: ['passkey'] },
    endpoints: {
      ...registerEndpoints(settings),
      ...authenticateEndpoints(settings),
      ...manageEndpoints(),
      ...signUpEndpoints(settings),
      ...signalEndpoints(settings),
    },
    $ERROR_CODES: PASSKEY_ERROR_CODES,
    rateLimit: [
      { path: '/sign-in/passkey', window: 60, max: 10 },
      { path: '/sign-up/passkey', window: 60, max: 10 },
      { path: '/passkey/request-sign-up', window: 60, max: 3 },
      { path: '/passkey/verify-registration', window: 60, max: 10 },
      { path: '/passkey/verify-two-factor', window: 60, max: 10 },
      { path: '/passkey/verify-step-up', window: 60, max: 10 },
    ],
    signIn: passkeyChallenge,
  }
}
