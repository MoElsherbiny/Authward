import {
  type AuthContext,
  type DataStore,
  type FieldDefinition,
  type PersonalField,
  SCHEDULED_DELETE,
  type User,
  type Where,
} from '@authward/core'
import type { ResolvedPrivacy } from './types'

/** A field that ties a table's rows to a user, and how. */
export interface UserModel {
  readonly model: string
  readonly field: string
  readonly mark: PersonalField
  /** Named in the `userModels` option, so core doesn't know about it. */
  readonly extra: boolean
}

/** Field names whose values are secrets even when the schema returns them. */
const SECRET =
  /pass(word|phrase)?|secret|token|hash|digest|nonce|salt|otp|codes$|credential|signature|cipher|^key$|private/i

/** How a field identifies a user, by its foreign key or its `personal` mark, or `null`. */
function markOf({ references, personal }: FieldDefinition): PersonalField | null {
  if (references?.model !== 'user') return personal ?? null
  return { holds: 'user-id', onErase: references.onDelete === 'set null' ? 'clear' : 'delete' }
}

/**
 * Every field that identifies a user: foreign keys to `user`, fields a plugin marked with
 * `personal` in its schema, and the tables named in `userModels`. It follows the schema, so a
 * new plugin is covered without a change here.
 */
export function userModels(context: AuthContext, settings: ResolvedPrivacy): UserModel[] {
  const { user: _, ...models } = context.schema
  const found: UserModel[] = Object.entries(models).flatMap(([model, { fields }]) =>
    Object.entries(fields).flatMap(([field, spec]) => {
      const mark = markOf(spec)
      return mark ? [{ model, field, mark, extra: false }] : []
    }),
  )
  const known = new Set(found.map(({ model, field }) => `${model}.${field}`))
  const named = Object.entries(settings.userModels).flatMap(([model, names]) =>
    [names].flat().map((field: string) => ({ model, field })),
  )
  for (const { model, field } of named)
    if (!known.has(`${model}.${field}`) && models[model]?.fields[field])
      found.push({ model, field, mark: { holds: 'user-id' }, extra: true })
  return found
}

/** The rows a field ties to this user, or `null` for an email address they never proved. */
export function rowsFor({ field, mark }: UserModel, user: User): Where[] | null {
  if (mark.holds === 'email' && !user.emailVerified) return null
  const value = mark.holds === 'email' ? user.email : user.id
  const conditions = Object.entries(mark.when ?? {}).map(([name, needed]) => ({
    field: name,
    value: needed,
  }))
  return [{ field, value }, ...conditions]
}

/** How many rows per table an erasure of this user deletes. */
export async function countRows(
  context: AuthContext,
  settings: ResolvedPrivacy,
  store: DataStore,
  user: User,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const entry of userModels(context, settings)) {
    const where = (entry.mark.onErase ?? 'delete') === 'delete' ? rowsFor(entry, user) : null
    const count = where ? await store.count(entry.model, where) : 0
    if (count > 0) counts[entry.model] = (counts[entry.model] ?? 0) + count
  }
  return counts
}

/** Whether the user asked for deletion and is in the grace period. */
export async function deletionPending(context: AuthContext, userId: string): Promise<boolean> {
  const where = [{ field: 'identifier', value: `${SCHEDULED_DELETE}:${userId}` }]
  return (await context.store.count('verification', where)) > 0
}

/** Fields on `auditEvent` belonging to the acting admin rather than the target user. */
const OTHER_ACTOR_FIELDS: ReadonlySet<string> = new Set([
  'actorId',
  'sessionId',
  'ipAddress',
  'userAgent',
])

/**
 * A row as its user may see it: without fields the schema hides or whose names mark them as
 * secrets, and without the ids and addresses of other people.
 */
export function publicRow(
  context: AuthContext,
  model: string,
  row: Readonly<Record<string, unknown>>,
  user: User,
): Record<string, unknown> {
  const fields = context.schema[model]?.fields ?? {}
  const mine: ReadonlySet<unknown> = new Set([user.id, user.email])
  const otherActor =
    model === 'auditEvent' &&
    row.actorId !== null &&
    row.actorId !== undefined &&
    row.actorId !== '' &&
    row.actorId !== user.id
  const result: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(row)) {
    const spec = fields[name]
    if (spec?.returned === false || SECRET.test(name)) continue
    if (otherActor && OTHER_ACTOR_FIELDS.has(name)) continue
    const person = spec?.personal !== undefined || spec?.references?.model === 'user'
    if (person && value !== null && value !== undefined && !mine.has(value)) continue
    result[name] = value
  }
  return result
}
