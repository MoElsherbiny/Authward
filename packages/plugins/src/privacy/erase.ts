import {
  type Account,
  type AuthContext,
  AuthwardError,
  cascadeDelete,
  type DataStore,
  deleteUserData,
  type EmitContext,
  emitEvent,
  erasePersonalRows,
  type FieldDefinition,
  type PluginUserDeletion,
  revokeUserTokens,
  SCHEDULED_DELETE,
  type User,
} from '@authward/core'
import { eraseAuditUser } from '../audit-log/erase'
import { countRows, rowsFor, userModels } from './models'
import { revokeAccountGrants } from './revoke'
import type { EraseMode, EraseResult, ResolvedPrivacy } from './types'

/** What an erasure needs from the endpoint that runs it. */
export type EraseContext = EmitContext & { readonly request: Request | undefined }

/** The user row, with plugin fields. */
export type UserRow = User & Record<string, unknown>

const ANONYMIZED = '@anonymized.invalid'

/** Whether this row is what `anonymize` leaves behind. */
export const isAnonymized = (user: Pick<User, 'email'>): boolean => user.email.endsWith(ANONYMIZED)

/** Clears a person from the audit log, keeping what happened. */
export async function eraseAudit(
  context: AuthContext,
  settings: ResolvedPrivacy,
  userId: string,
  store: DataStore = context.store,
): Promise<number> {
  if (!settings.eraseAuditLog || !context.schema.auditEvent) return 0
  return eraseAuditUser(context, userId, store)
}

/**
 * The plugin's part in every deletion of a user, whoever asked for it, inside the same
 * transaction: rows of `userModels`, the audit log and the app's `onErase`.
 */
export function privacyUserDeletion(
  settings: ResolvedPrivacy,
): Required<Pick<PluginUserDeletion, 'run'>> {
  return {
    async run(user, { store, context }) {
      await settings.onErase?.({ user, store })
      for (const entry of userModels(context, settings)) {
        const where = entry.extra ? rowsFor(entry, user) : null
        if (where) await store.deleteMany(entry.model, where)
      }
      await eraseAudit(context, settings, user.id, store)
    },
  }
}

/** Blank replacement for one non-core user field during `anonymize`. */
function clearedValue(spec: FieldDefinition, userId: string): unknown {
  if (spec.type === 'boolean') return false
  if (spec.required === false) return null
  switch (spec.type) {
    case 'string':
      return spec.unique ? `deleted-${userId}` : ''
    case 'number':
      return spec.unique ? undefined : 0
    case 'date':
      return new Date(0)
    case 'json':
      return {}
  }
}

/** Personal values on the user row replaced, for `anonymize`. */
function strippedUser(context: AuthContext, userId: string): Record<string, unknown> {
  const update: Record<string, unknown> = {
    name: 'Deleted user',
    email: `deleted-${userId}${ANONYMIZED}`,
    emailVerified: false,
    image: null,
  }
  const keep = new Set(['id', 'createdAt', 'updatedAt', ...Object.keys(update)])
  for (const [name, spec] of Object.entries(context.schema.user?.fields ?? {})) {
    if (keep.has(name)) continue
    const value = clearedValue(spec, userId)
    if (value !== undefined) update[name] = value
  }
  return update
}

/** Everything a deletion does except deleting the user row, which is stripped instead. */
async function anonymize(
  context: AuthContext,
  user: UserRow,
  before: (store: DataStore) => Promise<void>,
): Promise<void> {
  const { plugins } = context.resolved
  for (const { userDeletion } of plugins) await userDeletion?.check?.(user, context)
  const accounts = await context.store.findMany<Account & Record<string, unknown>>('account', {
    where: [{ field: 'userId', value: user.id }],
  })
  await context.store.transaction(async (store) => {
    await before(store)
    for (const { userDeletion } of plugins) await userDeletion?.run?.(user, { store, context })
    await cascadeDelete(store, context.schema, 'user', [user.id])
    await erasePersonalRows(store, context.schema, user)
    await revokeUserTokens(store, user.id, ['verify-email', SCHEDULED_DELETE])
    const where = [{ field: 'id', value: user.id }]
    if (!(await store.update('user', where, strippedUser(context, user.id))))
      throw new AuthwardError('FORBIDDEN', { message: 'A hook stopped the erasure.' })
  })
  await context.sessions.revokeForUser(user.id)
  await revokeAccountGrants(context, accounts)
}

/** Who asked for an erasure, and why. */
export interface EraseReason {
  readonly actorId?: string | undefined
  readonly reason?: 'inactive'
}

/**
 * Removes a user for an erasure request, all of it or none. `delete` is a normal deletion: it
 * runs `user.deleteUser.beforeDelete` and `afterDelete`, lets plugins refuse, for example for
 * an organization's only owner, and emits `user.deleted`. `anonymize` removes the same rows but
 * keeps a user row with no name, email or other personal values, for records that must keep
 * pointing at it. Either way sessions end at once and audit events keep what happened without
 * who or where, when `eraseAuditLog` is on.
 */
export async function eraseUserData(
  ctx: EraseContext,
  settings: ResolvedPrivacy,
  user: UserRow,
  mode: EraseMode,
  { actorId, reason }: EraseReason = {},
): Promise<EraseResult> {
  const { context } = ctx
  let deleted: Record<string, number> = {}
  let auditRowsErased = 0
  const before = async (store: DataStore): Promise<void> => {
    deleted = await countRows(context, settings, store, user)
    auditRowsErased = await eraseAudit(context, settings, user.id, store)
  }
  const by = actorId ? { actorId } : {}
  if (mode === 'delete') {
    await deleteUserData(ctx, user, {
      ...by,
      within: before,
      ...(reason ? { detail: { reason } } : {}),
    })
    deleted.user = 1
  } else await anonymize(context, user, before)
  const detail = { mode, ...(reason ? { reason } : {}) }
  // Emit without request headers so caller IP/user-agent PII is never attached to erasure events.
  await emitEvent({ context }, { type: 'user.erased', userId: user.id, ...by, detail })
  // The rows about the erasure itself name the user too.
  auditRowsErased += await eraseAudit(context, settings, user.id)
  return { mode, deleted, auditRowsErased }
}
