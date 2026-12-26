import { type HasKeyring, keyedHash, keyedHashes, timingSafeEqual } from '@authward/core'

const ROW_PURPOSE = 'audit-log:row'
const PII_PURPOSE = 'audit-log:pii'
const ERASURE_PURPOSE = 'audit-log:erasure'
const HEAD_PURPOSE = 'audit-log:head'

/** The fields a row's signature covers. */
export interface SignedFields {
  readonly type: string
  readonly userId: string | null
  readonly actorId: string | null
  readonly sessionId: string | null
  readonly ipAddress: string | null
  readonly userAgent: string | null
  readonly detail: unknown
  readonly createdAt: Date
  readonly expiresAt: Date
  readonly prevHash: string | null
  readonly prevExpiresAt: Date | null
  /** Random per row, so two identical events still sign differently and a copied row stands out. */
  readonly nonce: string
}

/** A stored row with its chain fields. */
export interface ChainRow extends SignedFields {
  readonly id: string
  readonly hash: string | null
  readonly piiDigest: string | null
  /** What was cleared, such as `user,client`. `null` for a row nobody erased. */
  readonly erasedFields: string | null
  readonly erasedAt: Date | null
  readonly erasureHash: string | null
}

/** A group of personal fields that is cleared together. */
export type PersonalPart = 'user' | 'actor' | 'client'

const PARTS: Readonly<Record<PersonalPart, (row: SignedFields) => readonly unknown[]>> = {
  user: (row) => [row.userId],
  actor: (row) => [row.actorId],
  client: (row) => [row.ipAddress, row.userAgent],
}
const PART_NAMES: readonly PersonalPart[] = ['user', 'actor', 'client']

/** Keys sorted at every depth, so the same data always serialises the same way. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`
}

/**
 * Whole seconds. Some databases drop milliseconds, so signing them would make
 * honest rows look edited.
 */
const seconds = (date: Date | null): number | null =>
  date === null ? null : Math.floor(new Date(date).getTime() / 1000)

const partText = (part: PersonalPart, row: SignedFields): string =>
  canonical([part, row.nonce, ...PARTS[part](row).map((value) => value ?? null)])

function rowText(fields: SignedFields, piiDigest: string): string {
  return canonical([
    2,
    fields.type,
    fields.sessionId,
    fields.detail ?? null,
    seconds(fields.createdAt),
    seconds(fields.expiresAt),
    fields.prevHash,
    seconds(fields.prevExpiresAt),
    fields.nonce,
    piiDigest,
  ])
}

/**
 * Signs a new row. Each group of personal fields is signed through its own digest, so erasing
 * one person later keeps the row checkable.
 */
export async function signRow(
  context: HasKeyring,
  fields: SignedFields,
): Promise<{ hash: string; piiDigest: string }> {
  const digests = await Promise.all(
    PART_NAMES.map((part) => keyedHash(context, PII_PURPOSE, partText(part, fields))),
  )
  const piiDigest = digests.join('.')
  return { hash: await keyedHash(context, ROW_PURPOSE, rowText(fields, piiDigest)), piiDigest }
}

const erasureText = (hash: string | null, fields: string, at: Date): string =>
  canonical([hash, fields, seconds(at)])

/** The columns that record an erasure. Only the holder of the secret can make them. */
export async function signErasure(
  context: HasKeyring,
  hash: string | null,
  parts: ReadonlySet<PersonalPart>,
  at: Date,
): Promise<{ erasedFields: string; erasedAt: Date; erasureHash: string }> {
  const erasedFields = PART_NAMES.filter((part) => parts.has(part)).join(',')
  const text = erasureText(hash, erasedFields, at)
  return {
    erasedFields,
    erasedAt: at,
    erasureHash: await keyedHash(context, ERASURE_PURPOSE, text),
  }
}

/** The groups already cleared on a row. */
export const erasedParts = (row: Pick<ChainRow, 'erasedFields'>): Set<PersonalPart> =>
  new Set(PART_NAMES.filter((part) => row.erasedFields?.split(',').includes(part)))

/** The newest hash of one chain, as stored in `auditHead`. */
export interface HeadFields {
  readonly chain: string
  readonly hash: string
  readonly hashExpiresAt: Date
}

const headText = (head: HeadFields): string =>
  canonical([head.chain, head.hash, seconds(head.hashExpiresAt)])

/** Signs a chain's newest hash. */
export const signHead = (context: HasKeyring, head: HeadFields): Promise<string> =>
  keyedHash(context, HEAD_PURPOSE, headText(head))

/** Whether a stored head is one this app wrote. */
export const checkHead = (
  context: HasKeyring,
  head: HeadFields & { readonly signature: string },
): Promise<boolean> => matchesAny(context, HEAD_PURPOSE, headText(head), head.signature)

async function matchesAny(
  context: HasKeyring,
  purpose: string,
  text: string,
  expected: string,
): Promise<boolean> {
  const encoder = new TextEncoder()
  const target = encoder.encode(expected)
  const candidates = await keyedHashes(context, purpose, text)
  return candidates.some((candidate) => timingSafeEqual(encoder.encode(candidate), target))
}

/** Whether each personal group still matches its digest, or was cleared by a signed erasure. */
async function personalPartsMatch(context: HasKeyring, row: ChainRow): Promise<boolean> {
  const erased = erasedParts(row)
  if (row.erasedFields || row.erasedAt || row.erasureHash) {
    if (!row.erasedFields || !row.erasedAt || !row.erasureHash) return false
    const text = erasureText(row.hash, row.erasedFields, new Date(row.erasedAt))
    if (!(await matchesAny(context, ERASURE_PURPOSE, text, row.erasureHash))) return false
  }
  const digests = (row.piiDigest ?? '').split('.')
  for (const [index, part] of PART_NAMES.entries()) {
    const ok = erased.has(part)
      ? PARTS[part](row).every((value) => (value ?? null) === null)
      : await matchesAny(context, PII_PURPOSE, partText(part, row), digests[index] ?? '')
    if (!ok) return false
  }
  return true
}

/** Checks one row's signatures with the current secret or a retired one. */
export async function checkRow(
  context: HasKeyring,
  row: ChainRow,
): Promise<'edited' | 'unsigned' | null> {
  if (!row.hash || !row.piiDigest || !row.nonce) return 'unsigned'
  if (!(await personalPartsMatch(context, row))) return 'edited'
  const ok = await matchesAny(context, ROW_PURPOSE, rowText(row, row.piiDigest), row.hash)
  return ok ? null : 'edited'
}
