import { emitEvent } from '@authward/core'
import type { Admin } from './guard'
import { SECURITY_HEADERS } from './layout'
import type { ServerRun } from './server-api'

type Part = {
  readonly data: string
  readonly count?: number | undefined
  readonly nextCursor: string | null
}

/** Maximum audit log rows streamed in a single CSV export. */
export const MAX_EXPORT_ROWS = 10_000

const EXPORT_WINDOW_MS = 60_000
const EXPORT_MAX_PER_WINDOW = 5
const MAX_TRACKED_ADMINS = 1000

/** What the audit log export needs of a request. */
export interface ExportRun extends ServerRun {
  readonly cookies?: readonly string[] | undefined
}

/** Per-admin sliding-window rate limiter for audit log CSV exports. */
export class ExportLimiter {
  private readonly hits: Map<string, number[]> = new Map()

  /** Returns `true` when this admin may start an export at `nowMs`. */
  allow(adminId: string, nowMs: number): boolean {
    const cutoff = nowMs - EXPORT_WINDOW_MS
    const recent = (this.hits.get(adminId) ?? []).filter((at) => at > cutoff)
    if (recent.length >= EXPORT_MAX_PER_WINDOW) {
      this.hits.set(adminId, recent)
      return false
    }
    recent.push(nowMs)
    this.hits.delete(adminId)
    this.hits.set(adminId, recent)
    if (this.hits.size > MAX_TRACKED_ADMINS) {
      const oldest = this.hits.keys().next().value
      if (oldest !== undefined) this.hits.delete(oldest)
    }
    return true
  }
}

function field(form: URLSearchParams, name: string, max = 255): string | undefined {
  const value = form.get(name)?.trim()
  return value && value.length <= max ? value : undefined
}

function rowsIn(chunk: Part, isFirst: boolean): number {
  if (typeof chunk.count === 'number') return chunk.count
  const nonEmpty = chunk.data.split('\n').filter(Boolean).length
  return Math.max(0, nonEmpty - (isFirst ? 1 : 0))
}

/**
 * Audit events matching the posted filter as one CSV file, streamed part by part up to
 * `MAX_EXPORT_ROWS`, or `null` without the audit log plugin. The download itself lands
 * in the audit log.
 */
export async function exportLog(
  run: ExportRun,
  admin: Admin,
  form: URLSearchParams,
): Promise<Response | null> {
  const { server, context } = run
  const type = field(form, 'type', 64)
  const userId = field(form, 'userId')
  const read = (cursor?: string, limit = MAX_EXPORT_ROWS): Promise<Part | null> =>
    server.call<Part>('exportAuditEvents', {
      query: { format: 'csv', type, userId, cursor, limit },
    })
  const first = await read(undefined, MAX_EXPORT_ROWS)
  if (!first) return null
  await emitEvent(run, {
    type: 'audit-log.exported',
    userId: admin.id,
    detail: { type: type ?? null, userId: userId ?? null },
  })
  const encoder = new TextEncoder()
  let part: Part | null = first
  let exported = 0
  let firstChunk = true
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!part) return controller.close()
      controller.enqueue(encoder.encode(part.data))
      exported += rowsIn(part, firstChunk)
      firstChunk = false
      const remaining = MAX_EXPORT_ROWS - exported
      part = part.nextCursor && remaining > 0 ? await read(part.nextCursor, remaining) : null
      if (!part) controller.close()
    },
  })
  const day = context.now().toISOString().slice(0, 10)
  const headers = new Headers({
    ...SECURITY_HEADERS,
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="audit-log-${day}.csv"`,
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  })
  for (const cookie of run.cookies ?? []) headers.append('set-cookie', cookie)
  return new Response(body, { headers })
}
