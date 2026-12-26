import { type AuthContext, isAuthwardError, steppedUpWithin } from '@authward/core'
import type { AuthBridge } from './bridge'
import { formToken } from './csrf'
import type { ServerApi } from './server-api'
import type { ResolvedDashboard } from './types'

/** The signed-in admin looking at the dashboard. */
export interface Admin {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly sessionId: string
  /** The hidden token every dashboard form carries. */
  readonly formToken: string
  /** What the role allows, as `resource:action`. */
  readonly permissions: ReadonlySet<string>
}

/** Whether the admin's role allows something, such as `audit-log:read`. */
export const allows = (admin: Admin, permission: string): boolean =>
  admin.permissions.has(permission)

/** Whether the visitor may see the dashboard, and if not, why. */
export type Gate =
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'step-up'; readonly admin: Admin; readonly twoFactor: boolean }
  | { readonly kind: 'open'; readonly admin: Admin }

type SessionAnswer = {
  session: { id: string }
  user: { id: string; name: string; email: string; twoFactorEnabled?: unknown }
}

/**
 * Decides what the visitor sees. The admin plugin's own permission check is the authority:
 * the dashboard asks Authward what the role allows, and a role that can't list users gets no
 * dashboard. Pages check their own permission on top. Then,
 * unless turned off, the session must have passed a second factor within `stepUpWithin`.
 */
export async function checkGate(
  bridge: AuthBridge,
  context: AuthContext,
  settings: ResolvedDashboard,
): Promise<Gate> {
  const current = await bridge.get<SessionAnswer | null>('/get-session', {
    disableCookieCache: 'true',
  })
  if (!current.data) return { kind: 'signed-out' }
  const { session, user } = current.data
  const held = await bridge.get<{ permissions: Record<string, string[]> }>('/admin/permissions')
  const permissions = new Set(
    Object.entries(held.data?.permissions ?? {}).flatMap(([resource, actions]) =>
      actions.map((action) => `${resource}:${action}`),
    ),
  )
  if (!permissions.has('user:list')) return { kind: 'forbidden' }
  const admin: Admin = {
    id: user.id,
    name: user.name,
    email: user.email,
    sessionId: session.id,
    formToken: await formToken(context, session.id),
    permissions,
  }
  if (settings.stepUpWithin === false) return { kind: 'open', admin }
  if (await steppedUpWithin({ context }, session.id, settings.stepUpWithin))
    return { kind: 'open', admin }
  return { kind: 'step-up', admin, twoFactor: user.twoFactorEnabled === true }
}

async function checkUserSessionAccess(
  input: { readonly bridge: AuthBridge; readonly server: ServerApi; readonly request: Request },
  userId: string,
): Promise<boolean> {
  if (input.server.has('listUserSessions')) {
    try {
      await input.server.call('listUserSessions', {
        query: { userId },
        headers: input.request.headers,
      })
      return true
    } catch (error) {
      if (isAuthwardError(error) && error.status < 500) return false
      throw error
    }
  }
  const answer = await input.bridge.get('/admin/list-user-sessions', { userId })
  return answer.status === 200
}

/**
 * Checks whether the signed-in admin may inspect a target user's sessions according to the
 * admin plugin's role hierarchy and `adminUserIds`, memoized per user id for one request.
 */
export function sessionAccessCheck(input: {
  readonly admin: Admin
  readonly bridge: AuthBridge
  readonly server: ServerApi
  readonly request: Request
}): (userId: string) => Promise<boolean> {
  const cache = new Map<string, boolean>([[input.admin.id, true]])
  return async (userId: string): Promise<boolean> => {
    const cached = cache.get(userId)
    if (cached !== undefined) return cached
    const ok = await checkUserSessionAccess(input, userId)
    cache.set(userId, ok)
    return ok
  }
}
