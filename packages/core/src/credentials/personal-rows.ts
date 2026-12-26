import type { User } from '../domain/models'
import type { PersonalField, SchemaDescription } from '../domain/schema'
import type { Row, Where } from '../storage/adapter'
import { cascadeDelete } from '../storage/cascade'
import type { DataStore } from '../storage/data-store'

const BATCH = 500

/** Stands in for a user id that a row must keep a value for. */
export const ERASED_USER = 'erased-user'

/** The rows a marked field ties to this user, or `null` when it can't identify them. */
function personalWhere(field: string, mark: PersonalField, user: User): Where[] | null {
  // Anyone can sign up with an address that is not theirs, so an unproven one reaches nothing.
  if (mark.holds === 'email' && !user.emailVerified) return null
  const conditions = Object.entries(mark.when ?? {}).map(([name, value]) => ({
    field: name,
    value,
  }))
  return [{ field, value: mark.holds === 'email' ? user.email : user.id }, ...conditions]
}

async function deleteRows(
  store: DataStore,
  schema: SchemaDescription,
  model: string,
  where: Where[],
): Promise<void> {
  for (;;) {
    const rows = await store.findMany<Row & { id: string }>(model, { where, limit: BATCH })
    const ids = rows.map((row) => row.id)
    if (ids.length === 0) return
    await cascadeDelete(store, schema, model, ids)
    await store.deleteMany(model, [{ field: 'id', operator: 'in', value: ids }])
    if (ids.length < BATCH) return
  }
}

/** Applies one field's mark to the user's rows. */
async function eraseField(
  store: DataStore,
  schema: SchemaDescription,
  model: string,
  field: string,
  user: User,
): Promise<void> {
  const spec = schema[model]?.fields[field]
  const mark = spec?.personal
  const where = mark && mark.onErase !== 'keep' ? personalWhere(field, mark, user) : null
  if (!where) return
  if (mark?.onErase === 'clear')
    await store.updateMany(model, where, { [field]: spec?.required === false ? null : ERASED_USER })
  else await deleteRows(store, schema, model, where)
}

/**
 * Deletes or clears rows that identify a user without a foreign key, as each field's
 * `personal` mark says. Rows with a foreign key are left to {@link cascadeDelete}.
 */
export async function erasePersonalRows(
  store: DataStore,
  schema: SchemaDescription,
  user: User,
): Promise<void> {
  for (const [model, { fields }] of Object.entries(schema))
    for (const field of Object.keys(fields)) await eraseField(store, schema, model, field, user)
}
