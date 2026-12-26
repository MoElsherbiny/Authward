import {
  type CookieContext,
  cookiesFor,
  type Session,
  serializeCookie,
  type User,
} from '@authward/core'
import { impersonationOf } from '../admin/service'
import { type DeviceCookie, deviceCookieHeader, readDeviceCookies } from './cookies'
import { SCAN_LIMIT } from './settings'

/** A live session of this browser with its user. */
export interface DeviceSession {
  readonly cookie: DeviceCookie
  readonly session: Session
  readonly user: User & Record<string, unknown>
}

/** Deletes a device cookie. */
export function clearDeviceCookie(ctx: CookieContext, cookie: DeviceCookie): void {
  ctx.setHeader('set-cookie', deviceCookieHeader(ctx, cookie.name, '', 0))
}

/**
 * The live sessions this browser holds, oldest cookie first. Cookies of ended sessions,
 * or of users who are gone, are deleted on the way.
 */
export async function deviceSessions(ctx: CookieContext): Promise<DeviceSession[]> {
  const live: DeviceSession[] = []
  for (const cookie of await readDeviceCookies(ctx, SCAN_LIMIT)) {
    const session = await ctx.context.sessions.findByToken(cookie.token)
    const impersonated = Boolean(
      session &&
        ctx.context.schema.impersonation &&
        (await impersonationOf(ctx.context, session.id)),
    )
    const user =
      session && !impersonated
        ? await ctx.context.store.findOne<User & Record<string, unknown>>('user', [
            { field: 'id', value: session.userId },
          ])
        : null
    if (session && user) live.push({ cookie, session, user })
    else clearDeviceCookie(ctx, cookie)
  }
  return live
}

/** Forgets the cookie cache, so the next read does not show the account switched from. */
export function clearSessionCache(ctx: CookieContext): void {
  const { sessionData } = cookiesFor(ctx)
  ctx.setHeader(
    'set-cookie',
    serializeCookie(sessionData.name, '', { ...sessionData.attributes, maxAge: 0 }),
  )
}
