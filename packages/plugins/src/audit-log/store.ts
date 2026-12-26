import type { AuthContext, Where } from '@authward/core'
import { rowsById } from '../shared/pages'
import type { AuditEvent, AuditPage, AuditQuery } from './types'

const MODEL = 'auditEvent'

/** Turns a stored row into the public event shape. */
export const toEvent = (row: AuditEvent): AuditEvent => ({
  id: row.id,
  type: row.type,
  userId: row.userId ?? null,
  actorId: row.actorId ?? null,
  sessionId: row.sessionId ?? null,
  ipAddress: row.ipAddress ?? null,
  userAgent: row.userAgent ?? null,
  detail: row.detail ?? null,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
})

function whereFor(query: AuditQuery): Where[] {
  const where: Where[] = []
  if (query.userId) where.push({ field: 'userId', value: query.userId })
  if (query.actorId) where.push({ field: 'actorId', value: query.actorId })
  if (query.ipAddress) where.push({ field: 'ipAddress', value: query.ipAddress })
  if (query.type?.endsWith('*'))
    where.push({ field: 'type', value: query.type.slice(0, -1), operator: 'starts_with' })
  else if (query.type) where.push({ field: 'type', value: query.type })
  if (query.from) where.push({ field: 'createdAt', value: query.from, operator: 'gte' })
  if (query.to) where.push({ field: 'createdAt', value: query.to, operator: 'lt' })
  return where
}

/** Reads a page of events, newest first. */
export async function queryEvents(context: AuthContext, query: AuditQuery): Promise<AuditPage> {
  const where = whereFor(query)
  const rows = await context.store.findMany<AuditEvent & Record<string, unknown>>(MODEL, {
    where,
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: Math.min(query.limit ?? 50, 200),
    offset: query.offset ?? 0,
  })
  return { events: rows.map(toEvent), total: await context.store.count(MODEL, where) }
}

/** One part of a full read, newest first. */
export interface AuditSlice {
  readonly events: AuditEvent[]
  /** Pass it to read on. `null` when this was the last part. */
  readonly nextCursor: string | null
}

/**
 * Reads about `size` events, newest first, from `cursor` on. A slice always ends between two
 * times, never inside a group of events with the same one, so none is skipped or repeated even
 * while events are added or expire.
 */
export async function readSlice(
  context: AuthContext,
  query: Omit<AuditQuery, 'limit' | 'offset'>,
  size: number,
  cursor?: string,
): Promise<AuditSlice> {
  const where = whereFor(query)
  if (cursor) where.push({ field: 'createdAt', operator: 'lt', value: new Date(cursor) })
  const rows = await context.store.findMany<AuditEvent & Record<string, unknown>>(MODEL, {
    where,
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: size,
  })
  const last = rows.at(-1)
  if (!last || rows.length < size) return { events: rows.map(toEvent), nextCursor: null }
  const at = new Date(last.createdAt)
  const events = rows.filter((row) => new Date(row.createdAt).getTime() !== at.getTime())
  const same = [...whereFor(query), { field: 'createdAt', value: at }]
  for await (const group of rowsById<AuditEvent & Record<string, unknown>>(
    context.store,
    MODEL,
    same,
  ))
    events.push(...group)
  return { events: events.map(toEvent), nextCursor: at.toISOString() }
}

/**
 * Reads every matching event, newest first, without holding them all in memory. For server
 * code that streams a full export to a file or bucket.
 * @example
 * for await (const events of readAuditEvents(await auth.$context, { type: 'admin.*' })) save(events)
 */
export async function* readAuditEvents(
  context: AuthContext,
  query: Omit<AuditQuery, 'limit' | 'offset'> = {},
): AsyncGenerator<AuditEvent[], void, undefined> {
  let cursor: string | undefined
  do {
    const slice = await readSlice(context, query, 500, cursor)
    if (slice.events.length > 0) yield slice.events
    cursor = slice.nextCursor ?? undefined
  } while (cursor)
}

const COLUMNS = [
  'id',
  'createdAt',
  'type',
  'userId',
  'actorId',
  'sessionId',
  'ipAddress',
  'userAgent',
  'detail',
  'expiresAt',
] as const

function cell(value: unknown): string {
  const text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'object' && value !== null
        ? JSON.stringify(value)
        : String(value ?? '')
  // A leading = + - @ makes spreadsheets run the cell as a formula.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/**
 * Turns events into CSV, safe to open in a spreadsheet. Pass `header: false` for the parts after
 * the first, so they can be added to the same file.
 */
export function toCsv(
  events: readonly AuditEvent[],
  options: { readonly header?: boolean } = {},
): string {
  const lines = events.map((event) => COLUMNS.map((column) => cell(event[column])).join(','))
  return [...(options.header === false ? [] : [COLUMNS.join(',')]), ...lines].join('\n')
}

/** One JSON object per line, the format most SIEMs and log shippers read. */
export function toNdjson(events: readonly AuditEvent[]): string {
  return events.map((event) => JSON.stringify(event)).join('\n')
}
