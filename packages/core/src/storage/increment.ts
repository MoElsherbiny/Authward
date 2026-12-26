import type { Row, Where } from './adapter'
import type { DataStore } from './data-store'

/** Each round at least one caller wins, so this many parallel callers can all finish. */
const MAX_ROUNDS = 64

/**
 * Adds to a number for adapters without an atomic `increment`: each row moves only while it
 * still holds the value that was read, and a caller that loses reads again after a short,
 * random wait.
 */
export async function incrementByCas(
  store: DataStore,
  model: string,
  where: readonly Where[],
  field: string,
  amount: number,
  update: Row,
): Promise<number> {
  const rows = await store.findMany<Row & { id: string }>(model, { where })
  let changed = 0
  for (const { id } of rows) {
    const mine = [...where, { field: 'id', value: id }]
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const row = await store.findOne<Row>(model, mine)
      if (!row) break
      const current = row[field]
      const next = Number(current ?? 0) + amount
      const same = [...mine, { field, value: current }]
      if ((await store.updateMany(model, same, { ...update, [field]: next })) > 0) {
        changed++
        break
      }
      await new Promise((resolve) => setTimeout(resolve, Math.random() * Math.min(round, 10)))
    }
  }
  return changed
}
