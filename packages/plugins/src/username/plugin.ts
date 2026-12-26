import { type AuthPlugin, AuthwardError } from '@authward/core'
import { PLUGIN_ERROR_CODES } from '../shared/errors'
import { type UsernameEndpoints, usernameEndpoints } from './endpoints'
import { resolveUsername } from './service'
import type { UsernameOptions } from './types'

/**
 * Sign-up and sign-in with a username and password, next to email. Names are unique whatever
 * their case, `username` holds the form used to sign in and `displayUsername` the one the user
 * typed. Reserved names, lockout, rate limits and two-factor work as they do for email. Needs
 * `emailAndPassword.enabled`.
 * @example
 * plugins: [username({ minLength: 4, reserved: ['acme'] })]
 */
export function username(options: UsernameOptions = {}): AuthPlugin<UsernameEndpoints> {
  const settings = resolveUsername(options)
  return {
    id: 'username',
    schema: {
      user: {
        fields: {
          username: { type: 'string', required: false, unique: true },
          displayUsername: { type: 'string', required: false },
        },
      },
    },
    endpoints: usernameEndpoints(settings),
    $ERROR_CODES: PLUGIN_ERROR_CODES,
    rateLimit: [
      { path: '/sign-in/username', window: 10, max: 3 },
      { path: '/sign-up/username', window: 10, max: 3 },
      { path: '/username/available', window: 60, max: 30 },
      { path: '/username/change', window: 60, max: 5 },
    ],
    validate(resolved) {
      const { enabled, requireEmailVerification } = resolved.emailAndPassword
      if (!enabled)
        throw new AuthwardError('INVALID_OPTIONS', {
          message: 'username: turn on emailAndPassword.enabled, which holds the password settings.',
        })
      if (settings.emailOptional && requireEmailVerification)
        throw new AuthwardError('INVALID_OPTIONS', {
          message:
            'username: emailOptional needs emailAndPassword.requireEmailVerification: false, or users without an email could never sign in.',
        })
    },
  }
}
