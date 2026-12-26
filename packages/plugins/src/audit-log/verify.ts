import { type AuthContext, base64UrlToBytes, bytesToBase64Url } from '@authward/core'
import { rowsById } from '../shared/pages'
import { type ChainRow, checkHead, checkRow } from './chain'
import { HEAD_MODEL, type HeadRow } from './heads'
import type { AuditProblem, AuditVerification } from './types'

const MODEL = 'auditEvent'
const BATCH = 500

type Row = ChainRow & Record<string, unknown>

/** A row that must exist unless it has expired, and what to report when it doesn't. */
interface Expected {
  readonly hash: string
  readonly expiresAt: Date | null
  readonly problem: AuditProblem
}

interface Tally {
  checked: number
  erased: number
  /** Every signed row's hash, and when the row expires. */
  readonly hashes: Map<string, Date>
  readonly previous: Set<string>
  readonly expected: Expected[]
  readonly problems: AuditProblem[]
}

async function inspect(context: AuthContext, row: Row, tally: Tally): Promise<void> {
  tally.checked += 1
  const problem = await checkRow(context, row)
  if (problem) tally.problems.push({ id: row.id, kind: problem })
  if (row.erasedFields) tally.erased += 1
  if (!row.hash) return
  if (tally.hashes.has(row.hash)) tally.problems.push({ id: row.id, kind: 'duplicate' })
  tally.hashes.set(row.hash, new Date(row.expiresAt))
  if (!row.prevHash) return
  tally.previous.add(row.prevHash)
  tally.expected.push({
    hash: row.prevHash,
    expiresAt: row.prevExpiresAt,
    problem: { id: row.id, kind: 'missing-previous' },
  })
}

/** The end of every chain must be a row that exists. */
async function inspectHeads(context: AuthContext, tally: Tally): Promise<void> {
  let found = 0
  for await (const heads of rowsById<HeadRow>(context.store, HEAD_MODEL)) {
    found += heads.length
    for (const head of heads) {
      const honest = await checkHead(context, head)
      if (honest)
        tally.expected.push({
          hash: head.hash,
          expiresAt: head.hashExpiresAt,
          problem: { id: head.id, kind: 'missing-newest' },
        })
      else tally.problems.push({ id: head.id, kind: 'head-edited' })
    }
  }
  if (found === 0 && tally.checked > 0)
    tally.problems.push({ id: HEAD_MODEL, kind: 'heads-missing' })
}

/** Which of these hashes are stored now. Catches rows written after the read began. */
async function storedNow(context: AuthContext, hashes: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (let from = 0; from < hashes.length; from += BATCH) {
    const rows = await context.store.findMany<Row>(MODEL, {
      where: [{ field: 'hash', operator: 'in', value: hashes.slice(from, from + BATCH) }],
    })
    for (const row of rows) if (row.hash) found.add(row.hash)
  }
  return found
}

async function reportMissing(context: AuthContext, tally: Tally): Promise<void> {
  const absent = tally.expected.filter((item) => !tally.hashes.has(item.hash))
  const late = await storedNow(context, [...new Set(absent.map((item) => item.hash))])
  const now = context.now().getTime()
  for (const { hash, expiresAt, problem } of absent) {
    const expired = expiresAt !== null && new Date(expiresAt).getTime() <= now
    if (!late.has(hash) && !expired) tally.problems.push(problem)
  }
}

/** Packs the end of every chain, for the operator to keep outside the database. */
function toCheckpoint(tally: Tally): string {
  const ends = [...tally.hashes]
    .filter(([hash]) => !tally.previous.has(hash))
    .map(([hash, expiresAt]) => [hash, Math.floor(expiresAt.getTime() / 1000)])
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(ends)))
}

function fromCheckpoint(checkpoint: string): Expected[] | null {
  try {
    const bytes = base64UrlToBytes(checkpoint)
    const ends: unknown = bytes && JSON.parse(new TextDecoder().decode(bytes))
    if (!Array.isArray(ends)) return null
    return ends.map((end: unknown) => {
      if (!Array.isArray(end) || typeof end[0] !== 'string' || typeof end[1] !== 'number')
        throw new TypeError('not a checkpoint')
      const [hash, expires] = end
      return {
        hash,
        expiresAt: new Date(expires * 1000),
        problem: { id: hash, kind: 'missing-checkpoint' },
      }
    })
  } catch {
    return null
  }
}

/**
 * Reads the whole log and checks it: every row's signature, with the current secret or a
 * retired one; every row that a newer row, the end of a chain or `checkpoint` points to, which
 * must still exist unless it has expired. Personal fields erased on a data request are allowed
 * and counted. Someone who can write to the database can still put back an older copy of the
 * whole log, so keep the returned `checkpoint` elsewhere and pass it to the next check.
 */
export async function verifyAuditLog(
  context: AuthContext,
  checkpoint?: string,
): Promise<AuditVerification> {
  const tally: Tally = {
    checked: 0,
    erased: 0,
    hashes: new Map(),
    previous: new Set(),
    expected: [],
    problems: [],
  }
  for await (const rows of rowsById<Row>(context.store, MODEL, [], BATCH))
    for (const row of rows) await inspect(context, row, tally)
  await inspectHeads(context, tally)
  if (checkpoint !== undefined) {
    const ends = fromCheckpoint(checkpoint)
    if (ends) tally.expected.push(...ends)
    else tally.problems.push({ id: 'checkpoint', kind: 'missing-checkpoint' })
  }
  await reportMissing(context, tally)
  const { checked, erased, problems } = tally
  return {
    valid: problems.length === 0,
    checked,
    erased,
    problems,
    checkpoint: toCheckpoint(tally),
  }
}
