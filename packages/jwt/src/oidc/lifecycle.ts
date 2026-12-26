import type { AuthEvent, EventListener } from '@authward/core'
import { notifyLogout } from './backchannel'
import type { Provider } from './provider'
import { GRANTS } from './schema'

/** Events that end every session of a user, so the apps they signed in to must stop too. */
const LOST_ACCESS = new Set([
  'password.reset',
  'admin.user-banned',
  'admin.sessions-revoked',
  'scim.user-deactivated',
  'scim.user-removed',
  'user.deletion-scheduled',
])
/** Events that may end one session or more. */
const SIGNED_OUT = new Set([...LOST_ACCESS, 'sign-out', 'session.revoked', 'password.changed'])

/**
 * Follows a user's sessions. When they recover their account or lose access to it, refresh
 * tokens are revoked. When a session ends, the apps signed in through it are told.
 */
export function followSessions(provider: Provider): EventListener {
  return async (event: AuthEvent, context) => {
    const { userId, type } = event
    if (!context || !userId || !SIGNED_OUT.has(type)) return
    if (LOST_ACCESS.has(type))
      await context.store.updateMany(GRANTS, [{ field: 'userId', value: userId }], {
        status: 'revoked',
      })
    await notifyLogout(context, provider, userId)
  }
}
