import type { Session } from '../domain/models'
import { emitEvent } from '../events/emit'
import { clientIpOf, getUserAgent } from './client-ip'
import { type CookieContext, setSessionCookie } from './session-cookies'
import type { CreateSessionOptions, SessionMeta } from './session-manager'

/** Reads where this call came from: the client IP and user agent. */
export function sessionMeta(ctx: CookieContext): SessionMeta {
  return {
    ipAddress: clientIpOf(ctx),
    userAgent: getUserAgent(ctx.headers),
  }
}

/**
 * Starts a new session for a user and sets its cookie. Sign-in endpoints call this,
 * so every sign-in gets a fresh token.
 * @param options extra session fields to set, or a shorter length
 */
export async function startSession(
  ctx: CookieContext,
  userId: string,
  options: CreateSessionOptions = {},
): Promise<Session> {
  const { session, token } = await ctx.context.sessions.create(userId, sessionMeta(ctx), options)
  await setSessionCookie(ctx, token, session.expiresAt)
  return session
}

/**
 * Replaces the current session with a new token, for example after a password or
 * role change, so a token captured before the change stops working.
 * @returns the new session, or `null` when the old one is already gone
 */
export async function rotateSession(
  ctx: CookieContext,
  sessionId: string,
): Promise<Session | null> {
  const current = await ctx.context.sessions.findById(sessionId)
  if (!current) return null
  const { session, token } = await ctx.context.sessions.rotate(current, sessionMeta(ctx))
  await setSessionCookie(ctx, token, session.expiresAt)
  // Plugins that keep facts about the old session move them to the new one.
  await emitEvent(ctx, {
    type: 'session.rotated',
    userId: session.userId,
    sessionId: session.id,
    detail: { sourceSessionId: current.id },
  })
  return session
}
