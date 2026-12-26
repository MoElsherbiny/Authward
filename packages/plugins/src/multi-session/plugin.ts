import type { AuthPlugin } from '@authward/core'
import { type MultiSessionEndpoints, multiSessionEndpoints } from './endpoints'
import { type MultiSessionOptions, resolveMultiSession } from './settings'
import { signOutAll, trackSession } from './track'

/**
 * Lets one browser hold several accounts and switch between them. Each session also lives
 * in its own signed httpOnly device cookie. The endpoints act only on sessions whose
 * cookies this browser sent, so one account can never reach another's sessions by id.
 * Signing out ends every session the browser holds.
 * @example
 * plugins: [multiSession({ maximumSessions: 3 })]
 */
export function multiSession(options: MultiSessionOptions = {}): AuthPlugin<MultiSessionEndpoints> {
  const settings = resolveMultiSession(options)
  return {
    id: 'multi-session',
    endpoints: multiSessionEndpoints,
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === '/sign-out',
          handler: async (ctx) => void (await signOutAll(ctx)),
        },
        { matcher: () => true, handler: async (ctx) => void (await trackSession(ctx, settings)) },
      ],
    },
    rateLimit: [
      { path: '/multi-session/set-active', window: 60, max: 30 },
      { path: '/multi-session/revoke', window: 60, max: 30 },
    ],
    $ERROR_CODES: { SESSION_NOT_FOUND: 404 },
  }
}
