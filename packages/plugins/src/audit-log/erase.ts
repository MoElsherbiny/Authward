import type { AuthContext, DataStore } from '@authward/core'
import { rowsById } from '../shared/pages'
import { type ChainRow, erasedParts, type PersonalPart, signErasure } from './chain'

const MODEL = 'auditEvent'
const MAX_CAS_ATTEMPTS = 5

type Row = ChainRow & Record<string, unknown>

/**
 * Erases one column of one row with compare-and-swap on `erasedFields` so concurrent
 * erasures of `userId` and `actorId` on the same row merge cleanly instead of clobbering
 * `erasedFields` and `erasureHash`.
 */
async function eraseRow(
  context: AuthContext,
  store: DataStore,
  initial: Row,
  column: string,
  part: PersonalPart,
  userId: string,
): Promise<boolean> {
  let current: Row | null = initial
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    if (!current || current[column] !== userId) return false
    const parts = erasedParts(current).add(part).add('client')
    const updated = await store.updateMany(
      MODEL,
      [
        { field: 'id', value: current.id },
        { field: 'erasedFields', value: current.erasedFields ?? null },
      ],
      {
        [column]: null,
        ipAddress: null,
        userAgent: null,
        ...(await signErasure(context, current.hash, parts, context.now())),
      },
    )
    if (updated === 1) return true
    current = await store.findOne<Row>(MODEL, [{ field: 'id', value: current.id }])
  }
  return false
}

/**
 * Erases one person from the audit log, for a deletion or erasure request: their user id, as
 * the subject and as the one who acted, with the IP address and user agent of those events.
 * The events stay, so the record of what happened is kept, and the log still verifies, because
 * each erasure is signed. Returns how many rows changed.
 */
export async function eraseAuditUser(
  context: AuthContext,
  userId: string,
  store: DataStore = context.store,
): Promise<number> {
  const changed = new Set<string>()
  const columns: readonly (readonly [string, PersonalPart])[] = [
    ['userId', 'user'],
    ['actorId', 'actor'],
  ]
  for (const [column, part] of columns) {
    for await (const rows of rowsById<Row>(store, MODEL, [{ field: column, value: userId }])) {
      for (const row of rows) {
        if (await eraseRow(context, store, row, column, part, userId)) changed.add(row.id)
      }
    }
  }
  return changed.size
}
