import { z } from 'zod'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { TOKEN_COLUMNS } from '../../oauth/token-store'
import type { AuthContext } from '../../services/context'
import { type KeyedColumn, resealValue, type SealedColumn } from '../../storage/sealed-column'
import type { StandardSchemaV1 } from '../../validation/standard-schema'

const PAGE = 200

/** What was found in one sealed column. */
export interface ResealedColumn {
  readonly model: string
  readonly field: string
  /** Values that already use the current secret. */
  readonly current: number
  /** Values moved to the current secret, or that would be with `dryRun`. */
  readonly resealed: number
  /** Values no configured secret opens. Their feature is broken until they are set again. */
  readonly unreadable: number
}

/** Rows that depend on the secret they were made with and can't be moved. */
export interface KeyedRows {
  readonly model: string
  readonly field: string
  readonly rows: number
  /** What stops working without the old secret, and what to do about it. */
  readonly note: string
}

/** What `resealSecrets` answers. */
export interface ResealReport {
  readonly columns: readonly ResealedColumn[]
  readonly keyed: readonly KeyedRows[]
  /** Values that still need an old secret after this run. 0 with nothing left to move. */
  readonly remaining: number
}

/** Input for `resealSecrets`. */
export interface ResealBody {
  /** Only counts, without writing. Default false. */
  readonly dryRun?: boolean | undefined
}

const resealBody: StandardSchemaV1<ResealBody | undefined, ResealBody> = z
  .object({ dryRun: z.boolean().optional() })
  .optional()
  .transform((value) => value ?? {})

async function walk(
  context: AuthContext,
  column: SealedColumn,
  dryRun: boolean,
): Promise<ResealedColumn & { readonly changed: number }> {
  const { model, field } = column
  const counts = { current: 0, resealed: 0, unreadable: 0, changed: 0 }
  let after: string | undefined
  for (;;) {
    const rows = await context.store.findMany<{ id: string } & Record<string, unknown>>(model, {
      ...(after === undefined ? {} : { where: [{ field: 'id', operator: 'gt', value: after }] }),
      sortBy: { field: 'id', direction: 'asc' },
      limit: PAGE,
    })
    for (const row of rows) {
      const sealed = row[field]
      if (typeof sealed !== 'string' || sealed === '') continue
      counts[await resealValue(context, column, row.id, sealed, dryRun)] += 1
    }
    after = rows.at(-1)?.id
    if (rows.length < PAGE || after === undefined) return { model, field, ...counts }
  }
}

async function countKeyed(context: AuthContext, column: KeyedColumn): Promise<KeyedRows> {
  const { model, field, note } = column
  return { model, field, note, rows: await context.store.count(model) }
}

/**
 * `auth.api.resealSecrets()`: moves every encrypted value to the current secret, and reports
 * what still depends on a retired one: two-factor secrets, provider tokens, SSO and webhook
 * secrets, signing keys and anything else a plugin declares. Run it after a rotation, before
 * you drop the old secret. It is safe to run again and while the app is serving. Server only.
 */
export const resealSecrets: Endpoint<
  '/maintenance/reseal',
  'POST',
  typeof resealBody,
  undefined,
  ResealReport,
  true
> = createEndpoint(
  '/maintenance/reseal',
  { method: 'POST', body: resealBody, serverOnly: true },
  async (ctx): Promise<ResealReport> => {
    const { context, body } = ctx
    const { plugins } = context.resolved
    const dryRun = body.dryRun === true
    const columns: ResealedColumn[] = []
    let remaining = 0
    for (const column of [...TOKEN_COLUMNS, ...plugins.flatMap((plugin) => plugin.sealed ?? [])]) {
      const { changed, ...counts } = await walk(context, column, dryRun)
      columns.push(counts)
      remaining += changed + (dryRun ? counts.resealed : 0)
    }
    const keyed: KeyedRows[] = []
    for (const column of plugins.flatMap((plugin) => plugin.keyed ?? []))
      keyed.push(await countKeyed(context, column))
    return { columns, keyed: keyed.filter((item) => item.rows > 0), remaining }
  },
)
