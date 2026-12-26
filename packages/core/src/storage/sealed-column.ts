import { openSealed, seal } from '../crypto/sealed'
import type { AuthContext } from '../services/context'

/** A column whose values are encrypted with {@link seal}, so a secret rotation can find it. */
export interface SealedColumn {
  /** The model, such as `twoFactor`. */
  readonly model: string
  readonly field: string
  /** The purpose the value is sealed under. */
  readonly purpose: string
}

/**
 * A column of keyed hashes. They can't be made again without the original value, so they
 * depend on the secret they were made with for as long as they are kept.
 */
export interface KeyedColumn {
  readonly model: string
  readonly field: string
  /** What stops working without the old secret, and what to do about it. */
  readonly note: string
}

/** The parts of the context sealed columns need. */
export type SealContext = Pick<AuthContext, 'keyring' | 'store' | 'logger'>

/** The result of moving one value to the current secret. */
export type ResealResult = 'current' | 'resealed' | 'unreadable' | 'changed'

/**
 * Opens a sealed column and, when only a retired secret opens it, saves it again under the
 * current one. The write happens only while the row still holds the value that was read.
 * @param row the row, with its `id`
 * @returns the plain value, or `null` when it is empty or no secret opens it
 */
export async function openColumn(
  context: SealContext,
  column: SealedColumn,
  row: { readonly id: string },
): Promise<string | null> {
  const sealed = (row as unknown as Record<string, unknown>)[column.field]
  if (typeof sealed !== 'string' || sealed === '') return null
  const opened = await openSealed(context, column.purpose, sealed)
  if (!opened) return null
  if (opened.stale) {
    try {
      await saveAgain(context, column, row.id, sealed, opened.value)
    } catch (error) {
      // The value is readable, so the request goes on. `npx @authward/cli reseal` tries again.
      context.logger.warn(`Could not seal ${column.model}.${column.field} again`, error)
    }
  }
  return opened.value
}

async function saveAgain(
  context: SealContext,
  { model, field, purpose }: SealedColumn,
  id: string,
  sealed: string,
  value: string,
): Promise<boolean> {
  const where = [
    { field: 'id', value: id },
    { field, value: sealed },
  ]
  const update = { [field]: await seal(context, purpose, value) }
  return (await context.store.updateMany(model, where, update)) > 0
}

/** Moves one value to the current secret, or with `dryRun` only says what it would do. */
export async function resealValue(
  context: SealContext,
  column: SealedColumn,
  id: string,
  sealed: string,
  dryRun: boolean,
): Promise<ResealResult> {
  const opened = await openSealed(context, column.purpose, sealed)
  if (!opened) return 'unreadable'
  if (!opened.stale) return 'current'
  if (dryRun) return 'resealed'
  return (await saveAgain(context, column, id, sealed, opened.value)) ? 'resealed' : 'changed'
}
