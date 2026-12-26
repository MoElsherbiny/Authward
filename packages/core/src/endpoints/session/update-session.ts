import { z } from 'zod'
import { AuthwardError } from '../../domain/errors'
import { toPublicRecord } from '../../domain/public-record'
import { createEndpoint, type Endpoint, type EndpointContext } from '../../http/endpoint'
import { requireSession } from '../../session/current-session'
import type { PublicSession } from '../../session/session-data'
import { checkSessionValues } from '../../session/session-fields'
import type { StandardSchemaV1 } from '../../validation/standard-schema'

/** Body for `updateSession`: extra session fields marked `input: true`. */
export type UpdateSessionBody = Readonly<Record<string, unknown>>

const updateSessionBody: StandardSchemaV1<UpdateSessionBody> = z.record(z.string(), z.unknown())

/** What `updateSession` and `setSessionFields` answer: the session as it is now. */
export interface UpdateSessionResult {
  readonly session: PublicSession
}

async function save(
  ctx: EndpointContext,
  sessionId: string,
  values: Readonly<Record<string, unknown>>,
): Promise<UpdateSessionResult> {
  const { sessions, schema } = ctx.context
  const stored = await sessions.findById(sessionId)
  const updated = stored && (await sessions.update(stored, values))
  if (!updated || !schema.session) throw new AuthwardError('NOT_FOUND')
  return { session: toPublicRecord(schema.session, updated) as PublicSession }
}

/**
 * `POST /update-session`: changes extra fields of the current session, such as a language.
 * Only fields in `session.additionalFields` marked `input: true` are taken, so a client can't
 * set a field your server relies on.
 * @throws AuthwardError UNAUTHORIZED, or VALIDATION_ERROR for any other field
 */
export const updateSession: Endpoint<
  '/update-session',
  'POST',
  typeof updateSessionBody,
  undefined,
  UpdateSessionResult
> = createEndpoint(
  '/update-session',
  { method: 'POST', blockImpersonation: true, body: updateSessionBody },
  async (ctx): Promise<UpdateSessionResult> => {
    const { session } = await requireSession(ctx)
    const model = ctx.context.schema.session
    if (!model) throw new AuthwardError('INTERNAL_ERROR')
    const values = checkSessionValues(model, ctx.body, true)
    if (Object.keys(values).length === 0)
      throw new AuthwardError('VALIDATION_ERROR', { message: 'Nothing to update.' })
    return save(ctx, session.id, values)
  },
)

/** Body for `setSessionFields`. */
export interface SetSessionFieldsBody {
  readonly sessionId: string
  /** Any extra session fields, whether or not they are marked `input`. */
  readonly fields: Readonly<Record<string, unknown>>
}

const setSessionFieldsBody: StandardSchemaV1<SetSessionFieldsBody> = z.object({
  sessionId: z.string().min(1).max(255),
  fields: z.record(z.string(), z.unknown()),
})

/**
 * `auth.api.setSessionFields()`: sets extra fields on any session from your server, such as
 * the active workspace after your own check. Never exposed over HTTP.
 * @throws AuthwardError NOT_FOUND or VALIDATION_ERROR
 */
export const setSessionFields: Endpoint<
  '/session/set-fields',
  'POST',
  typeof setSessionFieldsBody,
  undefined,
  UpdateSessionResult,
  true
> = createEndpoint(
  '/session/set-fields',
  { method: 'POST', body: setSessionFieldsBody, serverOnly: true },
  (ctx): Promise<UpdateSessionResult> => save(ctx, ctx.body.sessionId, ctx.body.fields),
)
