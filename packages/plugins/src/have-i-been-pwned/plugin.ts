import {
  type AuthPlugin,
  AuthwardError,
  type HookContext,
  isPasswordLeaked,
  type LeakCheckOptions,
} from '@authward/core'

/** Options for {@link haveIBeenPwned}. */
export interface HaveIBeenPwnedOptions extends LeakCheckOptions {
  /** Extra `path: field` pairs to check, such as `{ '/my/set-password': 'password' }`. */
  readonly paths?: Readonly<Record<string, string>>
  /** Refuse the password when the check can't run. Default false: allow it and log. */
  readonly failClosed?: boolean
}

/** Where a new password arrives, and in which body field. */
export const PASSWORD_PATHS: Readonly<Record<string, string>> = {
  '/sign-up/email': 'password',
  '/sign-up/username': 'password',
  '/change-password': 'newPassword',
  '/set-password': 'newPassword',
  '/reset-password': 'newPassword',
  '/email-otp/reset-password': 'password',
  '/phone-number/reset-password': 'newPassword',
  '/admin/create-user': 'password',
  '/admin/set-user-password': 'newPassword',
}

/**
 * Refuses new passwords found in known data breaches, through Have I Been Pwned's
 * k-anonymity range API: only five characters of the password's SHA-1 hash leave your
 * server. It checks sign-up, password change, every password reset and passwords set by admins. Core's
 * `emailAndPassword.checkLeakedPasswords` does the same for core routes; this plugin also covers plugin
 * routes.
 * @example
 * plugins: [haveIBeenPwned()]
 */
export function haveIBeenPwned(options: HaveIBeenPwnedOptions = {}): AuthPlugin {
  const paths = { ...PASSWORD_PATHS, ...options.paths }
  const fieldOf = (ctx: HookContext): string | undefined =>
    ctx.method === 'POST' ? paths[ctx.path] : undefined
  return {
    id: 'have-i-been-pwned',
    hooks: {
      before: [
        {
          matcher: (ctx) => fieldOf(ctx) !== undefined,
          async handler(ctx) {
            const field = fieldOf(ctx) ?? ''
            const value = (ctx.body as Record<string, unknown> | null)?.[field]
            if (typeof value !== 'string' || value === '') return undefined
            const leaked = await isPasswordLeaked(value, options)
            if (leaked === null) {
              if (options.failClosed) throw new AuthwardError('PASSWORD_LEAKED')
              ctx.context.logger.warn('The leaked password check could not run.')
            }
            if (leaked) throw new AuthwardError('PASSWORD_LEAKED')
            return undefined
          },
        },
      ],
    },
  }
}
