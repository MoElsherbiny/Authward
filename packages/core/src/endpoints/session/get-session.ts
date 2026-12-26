import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { getCurrentSession } from '../../session/current-session'
import type { SessionData } from '../../session/session-data'
import { getSessionQuery } from './schemas'

/**
 * `GET /get-session`: the signed-in session and user, or `null`, with whatever
 * `session.extend` adds. Extends the session when it is due and refreshes the cookie cache
 * when that is on.
 */
export const getSession: Endpoint<
  '/get-session',
  'GET',
  undefined,
  typeof getSessionQuery,
  SessionData | null
> = createEndpoint(
  '/get-session',
  { method: 'GET', query: getSessionQuery },
  async (ctx): Promise<SessionData | null> => {
    const data = await getCurrentSession(ctx, {
      disableCookieCache: ctx.query.disableCookieCache === true,
      disableRefresh: ctx.query.disableRefresh === true,
    })
    const extend = ctx.context.options.session?.extend
    // The session and user come last, so an extension can't replace them.
    return data && extend ? { ...(await extend(data)), ...data } : data
  },
)
