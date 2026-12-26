import type { AuthPlugin } from '@authward/core'
import { cookiesFor, serializeCookie } from '@authward/core'
import { pluginCookieName } from '../shared/cookie'

/** Options for {@link lastLoginMethod}. */
export interface LastLoginMethodOptions {
  /** Also keep it on the user as `lastLoginMethod`. Default false. */
  readonly storeInDatabase?: boolean
  /** Days the cookie lasts. Default 30. */
  readonly maxAgeDays?: number
}

const SUFFIX = 'last_login_method'

/** What `lastLoginMethod` adds to the user when `storeInDatabase` is on. */
export type LastLoginMethodFields = {
  readonly user: { lastLoginMethod?: string | null }
}

/**
 * Remembers how the user last signed in, such as `github` or `magic-link`, in a readable
 * cookie the sign-in page can use to show that method first. It holds no secret, so it is
 * not httpOnly. Read it in the browser with `getLastLoginMethod()` from the client plugin.
 * @example
 * plugins: [lastLoginMethod()]
 */
export function lastLoginMethod(
  options: LastLoginMethodOptions = {},
): AuthPlugin<Record<never, never>, LastLoginMethodFields> {
  const maxAge = (options.maxAgeDays ?? 30) * 86_400
  return {
    id: 'last-login-method',
    ...(options.storeInDatabase
      ? {
          schema: {
            user: {
              fields: { lastLoginMethod: { type: 'string', required: false, input: false } },
            },
          },
        }
      : {}),
    signIn: {
      async onSuccess(success, ctx) {
        const method = success.method.replace(/[^\w-]/g, '').slice(0, 64)
        const { attributes } = cookiesFor(ctx).sessionToken
        const name = pluginCookieName(ctx, SUFFIX)
        ctx.setHeader(
          'set-cookie',
          serializeCookie(name, method, { ...attributes, httpOnly: false, maxAge }),
        )
        if (options.storeInDatabase)
          await ctx.context.store.update('user', [{ field: 'id', value: success.user.id }], {
            lastLoginMethod: method,
          })
      },
    },
  }
}
