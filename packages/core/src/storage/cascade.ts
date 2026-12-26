import type { SchemaDescription } from '../domain/schema'
import type { Row, Where } from './adapter'
import type { DataStore } from './data-store'

const BATCH = 500

/** Every field that points at a model, from every model, including plugin tables. */
function referencesTo(schema: SchemaDescription, target: string) {
  return Object.entries(schema).flatMap(([model, definition]) =>
    Object.entries(definition.fields)
      .filter(([, spec]) => spec.references?.model === target)
      .map(([field, spec]) => ({ model, field, onDelete: spec.references?.onDelete ?? 'cascade' })),
  )
}

/**
 * Deletes or clears every row that points at deleted rows, as the foreign keys in the schema
 * say. Databases with foreign keys do this themselves; MongoDB and memory storage don't, and
 * without it a deleted organization's tokens and connections would keep working.
 */
export async function cascadeDelete(
  store: DataStore,
  schema: SchemaDescription,
  model: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return
  for (const child of referencesTo(schema, model)) {
    const where: Where[] = [{ field: child.field, operator: 'in', value: ids }]
    if (child.onDelete === 'restrict') continue
    if (child.onDelete === 'set null') {
      await store.updateMany(child.model, where, { [child.field]: null })
      continue
    }
    if (referencesTo(schema, child.model).length > 0) {
      for (let done = false; !done; ) {
        const rows = await store.findMany<Row & { id: string }>(child.model, {
          where,
          limit: BATCH,
        })
        const childIds = rows.map((row) => row.id)
        await cascadeDelete(store, schema, child.model, childIds)
        if (childIds.length > 0)
          await store.deleteMany(child.model, [{ field: 'id', operator: 'in', value: childIds }])
        done = rows.length < BATCH
      }
      continue
    }
    await store.deleteMany(child.model, where)
  }
}
