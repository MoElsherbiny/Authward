import {
  createEndpoint,
  type Endpoint,
  emitEvent,
  requireRecentIdentity,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { ownPasskey, toPublic, userPasskeys } from './service'
import type { Passkey, PasskeyRow } from './types'

/** Body for `POST /passkey/update-passkey`. */
export interface UpdatePasskeyBody {
  readonly id: string
  readonly name: string
}
/** Body for `POST /passkey/delete-passkey`. */
export interface DeletePasskeyBody {
  readonly id: string
}

const id = z.string().min(1).max(255)
const updateBody: StandardSchemaV1<UpdatePasskeyBody> = z.object({
  id,
  name: z.string().trim().min(1).max(100),
})
const deleteBody: StandardSchemaV1<DeletePasskeyBody> = z.object({ id })

/** The endpoints that list, rename and remove the signed-in user's passkeys. */
export type ManageEndpoints = {
  readonly listPasskeys: Endpoint<
    '/passkey/list-user-passkeys',
    'GET',
    undefined,
    undefined,
    Passkey[]
  >
  readonly updatePasskey: Endpoint<
    '/passkey/update-passkey',
    'POST',
    typeof updateBody,
    undefined,
    Passkey
  >
  readonly deletePasskey: Endpoint<
    '/passkey/delete-passkey',
    'POST',
    typeof deleteBody,
    undefined,
    { status: boolean }
  >
}

/** Builds the endpoints that manage passkeys. */
export function manageEndpoints(): ManageEndpoints {
  return {
    /** Lists the user's passkeys. */
    listPasskeys: createEndpoint(
      '/passkey/list-user-passkeys',
      { method: 'GET' },
      async (ctx): Promise<Passkey[]> => {
        const { user } = await requireSession(ctx)
        const rows = await userPasskeys(ctx, user.id)
        return rows.map(toPublic)
      },
    ),
    /** Renames a passkey. */
    updatePasskey: createEndpoint(
      '/passkey/update-passkey',
      { method: 'POST', blockImpersonation: true, body: updateBody },
      async (ctx): Promise<Passkey> => {
        const { user } = await requireSession(ctx)
        const row = await ownPasskey(ctx, user.id, ctx.body.id)
        const updated = await ctx.context.store.update<PasskeyRow>(
          'passkey',
          [{ field: 'id', value: row.id }],
          { name: ctx.body.name },
        )
        return toPublic(updated ?? { ...row, name: ctx.body.name })
      },
    ),
    /** Removes one of the user's passkeys. */
    deletePasskey: createEndpoint(
      '/passkey/delete-passkey',
      { method: 'POST', stepUp: true, body: deleteBody },
      async (ctx): Promise<{ status: boolean }> => {
        const current = await requireSession(ctx)
        await requireRecentIdentity(ctx, current)
        const { user } = current
        const row = await ownPasskey(ctx, user.id, ctx.body.id)
        await ctx.context.store.delete('passkey', [{ field: 'id', value: row.id }])
        await emitEvent(ctx, { type: 'passkey.removed', userId: user.id })
        return { status: true }
      },
    ),
  }
}
