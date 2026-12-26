import { AuthwardError } from '../domain/errors'
import type { Session, User } from '../domain/models'
import { toPublicRecord } from '../domain/public-record'
import type { SchemaDescription } from '../domain/schema'
import type { AuthContext } from '../services/context'
import { readCookieCache, setCookieCache } from './cookie-cache'
import {
  type CookieContext,
  clearSessionCookies,
  cookiesFor,
  readCookie,
  readSessionToken,
  setSessionCookie,
} from './session-cookies'
import type { SessionData } from './session-data'
import { hashToken } from './token'

/** Ways to skip parts of the session lookup. */
export interface GetSessionOptions {
  /** Always read the database, even when the cookie cache holds a copy. */
  readonly disableCookieCache?: boolean
  /** Do not extend the session on this call. */
  readonly disableRefresh?: boolean
}

/** Builds what clients see: the session and user without hidden fields. */
export function toSessionData(schema: SchemaDescription, session: Session, user: User) {
  const sessionModel = schema.session
  const userModel = schema.user
  if (!sessionModel || !userModel) throw new AuthwardError('INTERNAL_ERROR')
  return {
    session: toPublicRecord(sessionModel, session),
    user: toPublicRecord(userModel, user),
  } as unknown as SessionData
}

/** Loads a live session and its user. A session whose user is gone is revoked. */
async function loadSession(ctx: CookieContext, token: string) {
  const { context } = ctx
  const session = await context.sessions.findByToken(token)
  if (!session) return null
  const user = await context.store.findOne<User & Record<string, unknown>>('user', [
    { field: 'id', value: session.userId },
  ])
  if (user) return { session, user }
  await context.sessions.revoke(session)
  return null
}

/** Tells plugins that a session is still in use. Their errors are logged, not thrown. */
async function notifyExtended(context: AuthContext, session: Session): Promise<void> {
  for (const plugin of context.resolved.plugins) {
    if (plugin.onSessionExtended)
      await context.background(`${plugin.id} onSessionExtended`, () =>
        plugin.onSessionExtended?.(session, context),
      )
  }
}

/**
 * Finds the signed-in session for this call. It checks the cookie signature, the
 * cookie cache when on, the stored session and its user, then extends the session
 * when it is due and the renewed cookie can reach the client. Bad or stale cookies are cleared.
 * @returns the session and user, or `null` when nobody is signed in
 */
export async function getCurrentSession(
  ctx: CookieContext,
  options: GetSessionOptions = {},
): Promise<SessionData | null> {
  const { context } = ctx
  const token = await readSessionToken(ctx)
  if (!token) {
    if (readCookie(ctx, cookiesFor(ctx).sessionToken.name) !== undefined) clearSessionCookies(ctx)
    return null
  }
  const tokenHash = await hashToken(token)
  const cache = context.resolved.session.cookieCache.enabled
  if (cache && !options.disableCookieCache) {
    const cached = await readCookieCache(ctx, tokenHash)
    if (cached) return cached
  }

  const found = await loadSession(ctx, token)
  if (!found) {
    clearSessionCookies(ctx)
    return null
  }
  let { session } = found
  // Extending the row without delivering the cookie would sign an active user out early.
  if (!options.disableRefresh && !ctx.headersDiscarded) {
    const result = await context.sessions.refreshIfDue(session)
    session = result.session
    if (result.refreshed) {
      await setSessionCookie(ctx, token, session.expiresAt)
      await notifyExtended(context, session)
    }
  }
  const data = toSessionData(context.schema, session, found.user)
  if (cache) await setCookieCache(ctx, data, tokenHash)
  return data
}

/**
 * Like {@link getCurrentSession}, but for endpoints that need a signed-in user.
 * Always reads the database, so a revoked session is refused straight away.
 * @throws AuthwardError UNAUTHORIZED when nobody is signed in
 */
export async function requireSession(ctx: CookieContext): Promise<SessionData> {
  const data = await getCurrentSession(ctx, { disableCookieCache: true })
  if (!data) throw new AuthwardError('UNAUTHORIZED')
  return data
}
