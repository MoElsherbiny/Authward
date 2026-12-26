import {
  AuthwardError,
  clearSessionCookies,
  createEndpoint,
  type Endpoint,
  emitEvent,
  readSessionToken,
  type SessionData,
  type StandardSchemaV1,
  setSessionCookie,
  toSessionData,
} from '@authward/core'
import { z } from 'zod'
import { clearDeviceCookie, clearSessionCache, type DeviceSession, deviceSessions } from './service'

/** Body for `POST /multi-session/set-active` and `POST /multi-session/revoke`. */
export interface DeviceSessionBody {
  readonly sessionId: string
}

const sessionBody: StandardSchemaV1<DeviceSessionBody> = z.object({
  sessionId: z.string().min(1).max(255),
})

type Success = { success: boolean }

/** The multi-session endpoints. */
export type MultiSessionEndpoints = {
  readonly listDeviceSessions: Endpoint<
    '/multi-session/list-device-sessions',
    'GET',
    undefined,
    undefined,
    { sessions: SessionData[] }
  >
  readonly setActiveSession: Endpoint<
    '/multi-session/set-active',
    'POST',
    typeof sessionBody,
    undefined,
    SessionData
  >
  readonly revokeDeviceSession: Endpoint<
    '/multi-session/revoke',
    'POST',
    typeof sessionBody,
    undefined,
    Success
  >
}

/** One of this browser's sessions. Any other id, even a real one, reads as not found. */
function pick(held: readonly DeviceSession[], sessionId: string): DeviceSession {
  const found = held.find((entry) => entry.session.id === sessionId)
  if (!found)
    throw new AuthwardError('SESSION_NOT_FOUND', {
      status: 404,
      message: 'This browser holds no session with this id.',
    })
  return found
}

/** Lists the accounts signed in on this device. */
const listDeviceSessions: MultiSessionEndpoints['listDeviceSessions'] = createEndpoint(
  '/multi-session/list-device-sessions',
  { method: 'GET', blockImpersonation: true },
  async (ctx): Promise<{ sessions: SessionData[] }> => {
    const held = await deviceSessions(ctx)
    ctx.setHeader('cache-control', 'no-store')
    return {
      sessions: held.map((entry) => toSessionData(ctx.context.schema, entry.session, entry.user)),
    }
  },
)

/** Switches the active account on this device. */
const setActiveSession: MultiSessionEndpoints['setActiveSession'] = createEndpoint(
  '/multi-session/set-active',
  { method: 'POST', blockImpersonation: true, body: sessionBody },
  async (ctx): Promise<SessionData> => {
    const chosen = pick(await deviceSessions(ctx), ctx.body.sessionId)
    clearSessionCache(ctx)
    await setSessionCookie(ctx, chosen.cookie.token, chosen.session.expiresAt)
    await emitEvent(ctx, {
      type: 'session.switched',
      userId: chosen.session.userId,
      sessionId: chosen.session.id,
    })
    return toSessionData(ctx.context.schema, chosen.session, chosen.user)
  },
)

/** Signs one account out of this device. */
const revokeDeviceSession: MultiSessionEndpoints['revokeDeviceSession'] = createEndpoint(
  '/multi-session/revoke',
  { method: 'POST', blockImpersonation: true, body: sessionBody },
  async (ctx): Promise<Success> => {
    const held = await deviceSessions(ctx)
    const chosen = pick(held, ctx.body.sessionId)
    await ctx.context.sessions.revoke(chosen.session)
    clearDeviceCookie(ctx, chosen.cookie)
    await emitEvent(ctx, {
      type: 'session.revoked',
      userId: chosen.session.userId,
      sessionId: chosen.session.id,
    })
    if ((await readSessionToken(ctx)) !== chosen.cookie.token) return { success: true }
    const next = held.find((entry) => entry !== chosen)
    if (next) {
      clearSessionCache(ctx)
      await setSessionCookie(ctx, next.cookie.token, next.session.expiresAt)
    } else clearSessionCookies(ctx)
    return { success: true }
  },
)

/** All multi-session endpoints, for the plugin. */
export const multiSessionEndpoints: MultiSessionEndpoints = {
  listDeviceSessions,
  setActiveSession,
  revokeDeviceSession,
}
