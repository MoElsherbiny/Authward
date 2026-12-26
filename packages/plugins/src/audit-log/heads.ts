import { type AuthContext, randomString } from '@authward/core'
import { checkHead, type HeadFields, signHead } from './chain'

export const HEAD_MODEL = 'auditHead'
/** A chain nobody wrote to for this long is taken over instead of starting another. */
const IDLE = 10 * 60_000

/** A chain's newest hash, and the writer that extends it. */
export interface HeadRow extends HeadFields, Record<string, unknown> {
  readonly id: string
  readonly owner: string
  readonly signature: string
}

/** The end of the chain one writer extends. `chain` is `null` until its first row is stored. */
export interface ChainEnd {
  readonly chain: string | null
  readonly hash: string | null
  readonly expiresAt: Date | null
}

/**
 * Takes over a chain whose writer is gone, or starts a new one. Serverless instances come and
 * go, so without this each would leave a short chain of its own behind.
 */
export async function claimChain(context: AuthContext, owner: string): Promise<ChainEnd> {
  const idle = new Date(context.now().getTime() - IDLE)
  const candidates = await context.store.findMany<HeadRow>(HEAD_MODEL, {
    where: [{ field: 'updatedAt', operator: 'lt', value: idle }],
    sortBy: { field: 'updatedAt', direction: 'desc' },
    limit: 5,
  })
  for (const head of candidates) {
    // A changed head is left as it is, for the check to report.
    if (!(await checkHead(context, head))) continue
    const mine = [
      { field: 'chain', value: head.chain },
      { field: 'owner', value: head.owner },
      { field: 'hash', value: head.hash },
    ]
    if ((await context.store.updateMany(HEAD_MODEL, mine, { owner })) === 1)
      return { chain: head.chain, hash: head.hash, expiresAt: head.hashExpiresAt }
  }
  return { chain: null, hash: null, expiresAt: null }
}

/**
 * Records a new row as the end of the chain. When another writer has taken the chain over, the
 * row becomes the start of a branch with a head of its own.
 */
export async function advanceChain(
  context: AuthContext,
  owner: string,
  end: ChainEnd,
  row: { readonly hash: string; readonly expiresAt: Date },
): Promise<ChainEnd> {
  if (end.chain !== null) {
    const { chain } = end
    const next: HeadFields = { chain, hash: row.hash, hashExpiresAt: row.expiresAt }
    const moved = await context.store.updateMany(
      HEAD_MODEL,
      [
        { field: 'chain', value: chain },
        { field: 'owner', value: owner },
        { field: 'hash', value: end.hash },
      ],
      {
        hash: next.hash,
        hashExpiresAt: next.hashExpiresAt,
        signature: await signHead(context, next),
      },
    )
    if (moved === 1) return { chain, ...row }
  }
  const head: HeadFields = {
    chain: randomString(24),
    hash: row.hash,
    hashExpiresAt: row.expiresAt,
  }
  await context.store.create(HEAD_MODEL, {
    ...head,
    owner,
    signature: await signHead(context, head),
  })
  return { chain: head.chain, ...row }
}
