import type { AuthPlugin } from '@authward/core'
import { type OneTimeTokenEndpoints, oneTimeTokenEndpoints } from './endpoints'
import { type OneTimeTokenOptions, resolveOneTimeToken } from './settings'

/**
 * Hands a signed-in session on to another app or device with a short-lived, single-use
 * token, such as from a desktop app to its web page. Only the token's hash is stored, it
 * works once within `expiresIn` seconds, and it gives a new session of its own. It is
 * refused when the session it came from has ended, the user is banned, or an admin is
 * acting as the user.
 * @example
 * plugins: [oneTimeToken({ expiresIn: 120 })]
 */
export function oneTimeToken(options: OneTimeTokenOptions = {}): AuthPlugin<OneTimeTokenEndpoints> {
  return {
    id: 'one-time-token',
    schema: {
      session: {
        fields: {
          originCreatedAt: { type: 'date', required: false, returned: false, input: false },
        },
      },
    },
    endpoints: oneTimeTokenEndpoints(resolveOneTimeToken(options)),
    rateLimit: [
      { path: '/one-time-token/generate', window: 60, max: 10 },
      { path: '/one-time-token/verify', window: 60, max: 10 },
    ],
  }
}
