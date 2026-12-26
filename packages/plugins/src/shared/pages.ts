import type { DataStore, Row, Where } from '@authward/core'

/** A row with its id. */
export type IdRow = Row & { readonly id: string }

/**
 * Reads every matching row in batches, in id order. Each batch starts after the last id read,
 * so rows added or deleted meanwhile never make it skip or repeat another row.
 */
export async function* rowsById<T extends IdRow>(
  store: DataStore,
  model: string,
  where: readonly Where[] = [],
  size = 500,
): AsyncGenerator<T[], void, undefined> {
  let last: string | undefined
  for (;;) {
    const after: Where[] = last === undefined ? [] : [{ field: 'id', operator: 'gt', value: last }]
    const rows = await store.findMany<T>(model, {
      where: [...where, ...after],
      sortBy: { field: 'id', direction: 'asc' },
      limit: size,
    })
    if (rows.length > 0) yield rows
    if (rows.length < size) return
    last = rows.at(-1)?.id
  }
}
