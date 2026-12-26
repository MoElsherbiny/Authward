import { type AuthContext, type AuthEvent, randomString, redact } from '@authward/core'
import { withRetry } from '../shared/retry'
import { type ChainRow, signRow } from './chain'
import { createForwarder } from './forward'
import { advanceChain, type ChainEnd, claimChain } from './heads'
import { expiryFor } from './retention'
import { toEvent } from './store'
import type { AuditEvent, ResolvedAuditLog } from './types'

const MODEL = 'auditEvent'
const PRUNE_EVERY = 3_600_000

/** Stores events, then forwards them and deletes expired ones in the background. */
export interface AuditWriter {
  /** Resolves once the event is stored. Never waits for `forward` or for clean-up. */
  write(event: AuthEvent): Promise<void>
}

/**
 * Secrets and full email addresses are masked, then dates and other values become plain
 * JSON, as the database will return them.
 */
const plain = (detail: unknown): unknown =>
  detail === undefined || detail === null ? null : JSON.parse(JSON.stringify(redact(detail)))

/** The event's facts, with the request id that finds its lines in the logs. */
const detailOf = ({ detail, requestId }: AuthEvent): unknown =>
  plain(requestId ? { ...detail, requestId } : detail)

/**
 * Creates the writer for one auth instance. Rows are stored one at a time, so each points to
 * the row before it. Several servers each extend a chain of their own, which the check accepts.
 */
export function createAuditWriter(context: AuthContext, settings: ResolvedAuditLog): AuditWriter {
  const owner = randomString(24)
  const forward = createForwarder(context, settings)
  let prunedAt = 0
  let end: ChainEnd | undefined
  let queue: Promise<unknown> = Promise.resolve()

  async function append(event: AuthEvent): Promise<AuditEvent> {
    const previous = end ?? (await claimChain(context, owner))
    // Cleared until the head has moved, so a failure starts again from what is stored.
    end = undefined
    const fields = {
      type: event.type,
      userId: event.userId,
      actorId: event.actorId ?? null,
      sessionId: event.sessionId ?? null,
      ipAddress: event.ipAddress,
      userAgent: event.userAgent,
      detail: detailOf(event),
      createdAt: event.at,
      expiresAt: expiryFor(settings, event.type, event.at),
      prevHash: previous.hash,
      prevExpiresAt: previous.expiresAt,
      nonce: randomString(16),
    }
    const signature = await signRow(context, fields)
    const row = await context.store.create<ChainRow & Record<string, unknown>>(MODEL, {
      ...fields,
      ...signature,
    })
    if (!row) throw new Error('Audit log row was not stored')
    const stored = { hash: signature.hash, expiresAt: fields.expiresAt }
    try {
      end = await advanceChain(context, owner, previous, stored)
    } catch (error) {
      // The event itself is stored, and must not be stored again.
      context.logger.error('Audit log could not record the end of its chain', error)
    }
    return toEvent(row as unknown as AuditEvent)
  }

  function prune(): void {
    const now = context.now()
    if (now.getTime() - prunedAt < PRUNE_EVERY) return
    prunedAt = now.getTime()
    // Not awaited: `background` logs errors, and nobody signing in should wait for a clean-up.
    void context.background('audit log clean-up', () =>
      context.store.deleteMany(MODEL, [{ field: 'expiresAt', value: now, operator: 'lt' }]),
    )
  }

  return {
    async write(event) {
      if (settings.events && !settings.events.has(event.type)) return
      const run = queue.then(() => withRetry(() => append(event)))
      queue = run.catch(() => undefined)
      const stored = await run
      forward(stored)
      prune()
    },
  }
}
