import type { AuthEventType } from '@authward/core'

/** Options for {@link auditLog}. */
export interface AuditLogOptions {
  /**
   * Days to keep events. Older ones are deleted in the background as new ones arrive, and by
   * `auth.api.purgeExpired()`. Default 90.
   */
  readonly retentionDays?: number
  /**
   * Days to keep certain events, by type or by prefix ending in `*`, such as
   * `{ 'admin.*': 365, 'sign-in.failed': 30 }`. The most specific rule wins; others use
   * `retentionDays`. Rules apply to events written after a change.
   */
  readonly retention?: Readonly<Record<string, number>>
  /** The event types to keep. Default: every event. */
  readonly events?: readonly AuditEventType[]
  /**
   * Called with each stored event, for example to send it to a SIEM. It runs in the background,
   * so a slow or failing receiver never holds up a sign-in, and events may arrive out of order.
   * Errors are logged and never lose the stored row. Events here are redacted like everything
   * stored. On a serverless host, set `advanced.waitUntil` too, or the host may stop it midway.
   */
  readonly forward?: (event: AuditEvent) => void | Promise<void>
  /** Milliseconds before a `forward` call is given up. Default 5 000, at most 30 000. */
  readonly forwardTimeout?: number
}

/** An event type to keep, such as `sign-in.failed`. */
export type AuditEventType = AuthEventType

/** Options with defaults filled in. */
export interface ResolvedAuditLog {
  readonly retentionDays: number
  /** Rules sorted from most to least specific. */
  readonly retention: readonly RetentionRule[]
  readonly events: ReadonlySet<string> | null
  readonly forward: AuditLogOptions['forward']
  readonly forwardTimeout: number
}

/** One retention rule: an exact type, or a prefix when `prefix` is true. */
export interface RetentionRule {
  readonly match: string
  readonly prefix: boolean
  readonly days: number
}

/** One stored event. Rows are only ever added and expired, never changed. */
export interface AuditEvent {
  readonly id: string
  readonly type: string
  readonly userId: string | null
  readonly actorId: string | null
  readonly sessionId: string | null
  readonly ipAddress: string | null
  readonly userAgent: string | null
  readonly detail: Readonly<Record<string, unknown>> | null
  readonly createdAt: Date
  /** When the row is deleted under the retention rules. */
  readonly expiresAt: Date
}

/** Filters for reading the log. */
export interface AuditQuery {
  readonly userId?: string | undefined
  /** The admin or other user who acted. */
  readonly actorId?: string | undefined
  readonly ipAddress?: string | undefined
  /** An exact type, or a prefix ending in `*` such as `admin.*`. */
  readonly type?: string | undefined
  /** Only events at or after this time. */
  readonly from?: Date | undefined
  /** Only events before this time. */
  readonly to?: Date | undefined
  /** At most 200. Default 50. */
  readonly limit?: number | undefined
  readonly offset?: number | undefined
}

/** A page of events, newest first. */
export interface AuditPage {
  readonly events: AuditEvent[]
  readonly total: number
}

/** What `verifyAuditLog` found. */
export interface AuditVerification {
  /** True when every row is signed and unchanged, and none is missing before it expired. */
  readonly valid: boolean
  /** Rows read. */
  readonly checked: number
  /** Rows whose personal fields were erased on a data request. Still checked. */
  readonly erased: number
  readonly problems: readonly AuditProblem[]
  /**
   * The newest rows, packed. Keep it outside the database and pass it to the next check, which
   * then also notices a log that was emptied or replaced by an older copy.
   */
  readonly checkpoint: string
}

/**
 * One problem:
 * - `edited`: a row no longer matches its signature.
 * - `unsigned`: a row has no signature, because it was added by hand or its signature was removed.
 * - `duplicate`: a copy of another row.
 * - `missing-previous`: the row before `id` was deleted before it expired.
 * - `missing-newest`: the newest row of a chain was deleted before it expired.
 * - `missing-checkpoint`: a row from the checkpoint is gone, or the checkpoint can't be read.
 * - `head-edited`: the stored end of a chain doesn't match its signature.
 * - `heads-missing`: there are events, but nothing records where their chains end.
 */
export interface AuditProblem {
  /** The row that shows the problem, or the hash of the missing one for `missing-checkpoint`. */
  readonly id: string
  readonly kind:
    | 'edited'
    | 'unsigned'
    | 'duplicate'
    | 'missing-previous'
    | 'missing-newest'
    | 'missing-checkpoint'
    | 'head-edited'
    | 'heads-missing'
}
