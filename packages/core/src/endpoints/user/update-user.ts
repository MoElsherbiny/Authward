import { z } from 'zod'
import { readAdditionalInput } from '../../credentials/additional-input'
import { AuthwardError } from '../../domain/errors'
import { emitEvent } from '../../events/emit'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { getCurrentSession, requireSession } from '../../session/current-session'
import type { PublicUser } from '../../session/session-data'
import type { StandardSchemaV1 } from '../../validation/standard-schema'
import { publicUser } from '../email-password/guards'
import { imageUrl } from '../email-password/schemas'

/** Body for `updateUser`. Extra user fields that sign-up accepts may be sent too. */
export interface UpdateUserBody {
  readonly name?: string | undefined
  /** A new avatar link, or `null` to remove it. */
  readonly image?: string | null | undefined
}

/** Extra keys are kept so extra user fields can be read; core fields are never taken. */
const updateUserBody: StandardSchemaV1<UpdateUserBody> = z.looseObject({
  name: z.string().trim().min(1).max(255).optional(),
  image: imageUrl.nullable().optional(),
})

/** What `updateUser` answers: the user as it is now. */
export interface UpdateUserResult {
  readonly user: PublicUser
}

/**
 * `POST /update-user`: changes the signed-in user's name, avatar and extra fields that
 * sign-up accepts. Email, email verification, roles and other server-only fields are never
 * read from the body: email has its own verified flow in `changeEmail`.
 * @throws AuthwardError UNAUTHORIZED, or VALIDATION_ERROR when nothing valid is given
 */
export const updateUser: Endpoint<
  '/update-user',
  'POST',
  typeof updateUserBody,
  undefined,
  UpdateUserResult
> = createEndpoint(
  '/update-user',
  { method: 'POST', blockImpersonation: true, body: updateUserBody },
  async (ctx): Promise<UpdateUserResult> => {
    const { context, body } = ctx
    const { user, session } = await requireSession(ctx)
    const changes: Record<string, unknown> = {
      ...readAdditionalInput(context, body as unknown as Record<string, unknown>, true),
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.image === undefined ? {} : { image: body.image }),
    }
    const fields = Object.keys(changes)
    if (fields.length === 0)
      throw new AuthwardError('VALIDATION_ERROR', { message: 'Nothing to update.' })
    const updated = await context.store.update('user', [{ field: 'id', value: user.id }], changes)
    if (!updated) throw new AuthwardError('UNAUTHORIZED')
    await emitEvent(ctx, {
      type: 'user.updated',
      userId: user.id,
      sessionId: session.id,
      detail: { fields },
    })
    const fresh = await getCurrentSession(ctx, { disableCookieCache: true })
    return { user: fresh ? fresh.user : publicUser(context, updated as typeof user) }
  },
)
