import {
  type AuthContext,
  createEndpoint,
  type Endpoint,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { type AuditSlice, queryEvents, readSlice, toCsv, toNdjson } from './store'
import type { AuditEvent, AuditPage, AuditQuery, AuditVerification } from './types'
import { verifyAuditLog } from './verify'

/** Query for the signed-in user's own events. */
export interface OwnEventsQuery {
  readonly type?: string | undefined
  readonly limit?: number | undefined
  readonly offset?: number | undefined
}

/** Events in one answer of `exportAuditEvents`, unless `limit` says fewer. */
const EXPORT_ROWS = 10_000
const EXPORT_BATCH = 1000

/** What `exportAuditEvents` takes: the filters, a format and where to go on. */
export interface ExportQuery extends Omit<AuditQuery, 'limit' | 'offset'> {
  /** About how many events one answer holds. Default and at most 10 000. */
  readonly limit?: number | undefined
  /** `nextCursor` from the answer before, to read on. */
  readonly cursor?: string | undefined
  /** Default `json`. `ndjson` is one event per line, for SIEMs and log shippers. */
  readonly format?: 'json' | 'csv' | 'ndjson' | undefined
}

/** An export, ready to send as a file. */
export interface AuditExport {
  readonly contentType: 'application/json' | 'text/csv' | 'application/x-ndjson'
  readonly data: string
  /** Events in `data`. */
  readonly count: number
  /** There are more events: call again with it as `cursor`. `null` when this was the last part. */
  readonly nextCursor: string | null
}

/** What `verifyAuditLog` takes. */
export interface VerifyQuery {
  /** The `checkpoint` an earlier check returned, kept outside the database. */
  readonly checkpoint?: string | undefined
}

/** Query values arrive as strings over HTTP and as numbers or dates from `auth.api`. */
type Loose<T> = { readonly [K in keyof T]?: T[K] | string | undefined }

const int = (min: number, max: number) =>
  z
    .union([z.number(), z.string()])
    .transform(Number)
    .pipe(z.number().int().min(min).max(max))
    .optional()
const date = z
  .union([z.date(), z.string()])
  .transform((value) => new Date(value))
  .pipe(z.date())
  .optional()

const paging = { type: z.string().max(64).optional(), limit: int(1, 200), offset: int(0, 100_000) }
const id = z.string().max(255).optional()
const filters = {
  type: paging.type,
  userId: id,
  actorId: id,
  ipAddress: z.string().max(64).optional(),
  from: date,
  to: date,
}

const ownQuery: StandardSchemaV1<Loose<OwnEventsQuery>, OwnEventsQuery> = z.object(paging)
const fullQuery: StandardSchemaV1<Loose<AuditQuery>, AuditQuery> = z.object({
  ...filters,
  ...paging,
})
const exportQuery: StandardSchemaV1<Loose<ExportQuery>, ExportQuery> = z.object({
  ...filters,
  limit: int(1, EXPORT_ROWS),
  cursor: z.iso.datetime().optional(),
  format: z.enum(['json', 'csv', 'ndjson']).optional(),
})
const verifyQuery: StandardSchemaV1<VerifyQuery> = z.object({ checkpoint: z.string().optional() })

/** The audit log endpoints. */
export type AuditLogEndpoints = {
  readonly listAuditEvents: Endpoint<
    '/audit-log/list',
    'GET',
    undefined,
    typeof ownQuery,
    AuditPage
  >
  readonly queryAuditEvents: Endpoint<
    '/audit-log/query',
    'GET',
    undefined,
    typeof fullQuery,
    AuditPage,
    true
  >
  readonly exportAuditEvents: Endpoint<
    '/audit-log/export',
    'GET',
    undefined,
    typeof exportQuery,
    AuditExport,
    true
  >
  readonly verifyAuditLog: Endpoint<
    '/audit-log/verify',
    'GET',
    undefined,
    typeof verifyQuery,
    AuditVerification,
    true
  >
}

function sanitizeOwnEvent(event: AuditEvent, userId: string): AuditEvent {
  if (!event.actorId || event.actorId === userId) return event
  return { ...event, actorId: null, sessionId: null, ipAddress: null, userAgent: null }
}

/** `GET /audit-log/list`: the signed-in user's own security history. */
const listAuditEvents: AuditLogEndpoints['listAuditEvents'] = createEndpoint(
  '/audit-log/list',
  { method: 'GET', blockImpersonation: true, query: ownQuery },
  async (ctx): Promise<AuditPage> => {
    const { user } = await requireSession(ctx)
    const page = await queryEvents(ctx.context, { ...ctx.query, userId: user.id })
    return {
      ...page,
      events: page.events.map((event) => sanitizeOwnEvent(event, user.id)),
    }
  },
)

/** `auth.api.queryAuditEvents`: any user's events, for your server code only. */
const queryAuditEvents: AuditLogEndpoints['queryAuditEvents'] = createEndpoint(
  '/audit-log/query',
  { method: 'GET', query: fullQuery, serverOnly: true },
  (ctx): Promise<AuditPage> => queryEvents(ctx.context, ctx.query),
)

/** Ends in a line break, so the parts of a long export can be added to one file. */
const lines = (text: string): string => (text ? `${text}\n` : '')

/** Reads slices until the answer is full or the log ends. */
async function collect(
  context: AuthContext,
  { cursor, limit = EXPORT_ROWS, ...query }: Omit<ExportQuery, 'format'>,
): Promise<AuditSlice> {
  const events: AuditEvent[] = []
  let nextCursor: string | null = cursor ?? null
  do {
    const size = Math.min(limit - events.length, EXPORT_BATCH)
    const slice = await readSlice(context, query, size, nextCursor ?? undefined)
    events.push(...slice.events)
    nextCursor = slice.nextCursor
  } while (nextCursor && events.length < limit)
  return { events, nextCursor }
}

/**
 * `auth.api.exportAuditEvents`: events as JSON, CSV or JSON lines, newest first, for your server
 * code only. Call it until `nextCursor` is `null` to get them all.
 */
const exportAuditEvents: AuditLogEndpoints['exportAuditEvents'] = createEndpoint(
  '/audit-log/export',
  { method: 'GET', query: exportQuery, serverOnly: true },
  async (ctx): Promise<AuditExport> => {
    const { format, ...query } = ctx.query
    const { events, nextCursor } = await collect(ctx.context, query)
    const rest = { count: events.length, nextCursor }
    if (format === 'csv') {
      const data = lines(toCsv(events, { header: query.cursor === undefined }))
      return { contentType: 'text/csv', data, ...rest }
    }
    if (format === 'ndjson')
      return { contentType: 'application/x-ndjson', data: lines(toNdjson(events)), ...rest }
    return { contentType: 'application/json', data: JSON.stringify(events), ...rest }
  },
)

/** `auth.api.verifyAuditLog`: checks that no row was changed or removed, for your server code only. */
const verifyAuditLogEndpoint: AuditLogEndpoints['verifyAuditLog'] = createEndpoint(
  '/audit-log/verify',
  { method: 'GET', query: verifyQuery, serverOnly: true },
  (ctx): Promise<AuditVerification> => verifyAuditLog(ctx.context, ctx.query.checkpoint),
)

/** Every audit log endpoint. */
export const auditLogEndpoints: AuditLogEndpoints = {
  listAuditEvents,
  queryAuditEvents,
  exportAuditEvents,
  verifyAuditLog: verifyAuditLogEndpoint,
}
