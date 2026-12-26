import { toPublicRecord } from '../../domain/public-record'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { requireSession } from '../../session/current-session'
import type { PublicSession } from '../../session/session-data'

/** `GET /list-sessions`: every live session of the signed-in user, newest first. */
export const listSessions: Endpoint<
  '/list-sessions',
  'GET',
  undefined,
  undefined,
  PublicSession[]
> = createEndpoint('/list-sessions', { method: 'GET' }, async (ctx): Promise<PublicSession[]> => {
  const { user } = await requireSession(ctx)
  const model = ctx.context.schema.session
  const sessions = await ctx.context.sessions.listForUser(user.id)
  return sessions.map((session) =>
    model
      ? (toPublicRecord(model, session) as PublicSession)
      : (session as unknown as PublicSession),
  )
})
