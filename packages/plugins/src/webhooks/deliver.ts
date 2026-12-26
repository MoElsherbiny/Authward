import type { AuthContext, AuthEvent } from '@authward/core'
import { checkHost, defaultResolveHost } from '../shared/public-address'
import { withRetry } from '../shared/retry'
import { countFailure, countSuccess } from './health'
import { ERASURE_EVENTS, isAdminEvent, organizationOf, payloadOf, secretsOf } from './payload'
import { DELIVERY_MODEL, type DeliveryRow, ENDPOINT_MODEL, type EndpointRow, wants } from './rows'
import { endpointsOf } from './scope'
import { send } from './send'
import { isAllowedLocal, type ResolvedWebhooks, urlAllowed } from './settings'
import { signWebhook } from './signing'

const DAY = 86_400_000
/** How often events also pick up due retries, and how many at a time. */
const DRAIN_EVERY = 10_000
const DRAIN_LIMIT = 25
const PRUNE_EVERY = 3_600_000
/** Failures that trying again can't fix. */
const FINAL: ReadonlySet<string> = new Set(['disabled', 'blocked', 'secret'])

/** An endpoint isn't told about its own creation, changes or new secret; the others are. */
const isAbout = (event: AuthEvent, endpoint: EndpointRow): boolean =>
  event.type.startsWith('webhook.') && event.detail?.endpointId === endpoint.id

/** What one run over due deliveries did. */
export interface DrainResult {
  readonly attempted: number
  /** Whether as many were due as the run could take, so there may be more. */
  readonly more: boolean
}

/** Sends deliveries and keeps their state. One per auth instance. */
export interface Deliverer {
  /** Queues one delivery per endpoint that wants the event, then sends them in the background. */
  enqueue(event: AuthEvent): Promise<void>
  /** Sends one delivery now, unless another worker took it first. */
  attempt(row: DeliveryRow): Promise<void>
  /** Sends deliveries whose retry is due and deletes old finished ones. */
  processDue(limit: number): Promise<DrainResult>
}

/** Creates the deliverer for one auth instance. */
export function createDeliverer(context: AuthContext, settings: ResolvedWebhooks): Deliverer {
  const { store } = context
  const fetcher = settings.fetch ?? context.resolved.fetch
  const resolve =
    settings.resolveHost === undefined
      ? defaultResolveHost(context.resolved.fetch)
      : settings.resolveHost
  let drainedAt = 0
  let prunedAt = 0

  /** Saves how an attempt ended, unless the delivery was replayed or taken over meanwhile. */
  async function finish(row: DeliveryRow, update: Partial<DeliveryRow>): Promise<void> {
    await store.updateMany(
      DELIVERY_MODEL,
      [
        { field: 'id', value: row.id },
        { field: 'attempts', value: row.attempts },
        { field: 'status', value: 'pending' },
      ],
      { nextAttemptAt: null, leaseUntil: null, ...update },
    )
  }

  async function failed(
    row: DeliveryRow,
    endpoint: EndpointRow | null,
    lastStatus: number | null,
    lastError: string,
  ): Promise<void> {
    const wait = settings.retrySchedule[row.attempts - 1]
    if (wait !== undefined && !FINAL.has(lastError)) {
      const nextAttemptAt = new Date(context.now().getTime() + wait * 1000)
      return finish(row, { nextAttemptAt, lastStatus, lastError })
    }
    await finish(row, { status: 'dead', lastStatus, lastError })
    if (endpoint) await countFailure(context, endpoint, settings.disableAfter)
  }

  /** Why an endpoint URL can't be sent to now, or null when it can. */
  async function refusal(url: string): Promise<'blocked' | 'dns' | null> {
    if (!urlAllowed(settings, url)) return 'blocked'
    if (isAllowedLocal(settings, url)) return null
    const host = await checkHost(url, resolve)
    return host === 'public' ? null : host === 'private' ? 'blocked' : 'dns'
  }

  /** Takes a delivery atomically: only the worker whose update moves 1 row sends it. */
  async function claim(row: DeliveryRow): Promise<DeliveryRow | null> {
    const attempts = row.attempts + 1
    const leaseUntil = new Date(context.now().getTime() + settings.timeout * 3)
    const moved = await store.updateMany(
      DELIVERY_MODEL,
      [
        { field: 'id', value: row.id },
        { field: 'status', value: 'pending' },
        { field: 'attempts', value: row.attempts },
      ],
      { attempts, nextAttemptAt: leaseUntil, leaseUntil },
    )
    return moved === 1 ? { ...row, attempts } : null
  }

  async function post(row: DeliveryRow, endpoint: EndpointRow, secrets: string[]) {
    const timestamp = Math.floor(context.now().getTime() / 1000)
    const body = JSON.stringify({ id: row.id, ...row.payload })
    const headers = {
      'content-type': 'application/json',
      'user-agent': 'Authward-Webhooks/1',
      'webhook-id': row.id,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': await signWebhook({ secrets, id: row.id, timestamp, body }),
    }
    return send(fetcher, { url: endpoint.url, body, headers }, settings.timeout)
  }

  async function attempt(row: DeliveryRow): Promise<void> {
    const claimed = await claim(row)
    if (!claimed) return
    const endpoint = await store.findOne<EndpointRow>(ENDPOINT_MODEL, [
      { field: 'id', value: row.endpointId },
    ])
    if (!endpoint?.enabled) return failed(claimed, null, null, 'disabled')
    const refused = await refusal(endpoint.url)
    if (refused) return failed(claimed, endpoint, null, refused)
    const secrets = await secretsOf(context, endpoint)
    if (!secrets) return failed(claimed, endpoint, null, 'secret')
    const result = await post(claimed, endpoint, secrets)
    if (!result.ok) return failed(claimed, endpoint, result.status, result.kind)
    await finish(claimed, { status: 'succeeded', lastStatus: result.status, lastError: null })
    await countSuccess(context, endpoint)
  }

  async function prune(): Promise<void> {
    const cutoff = new Date(context.now().getTime() - settings.retentionDays * DAY)
    await store.deleteMany(DELIVERY_MODEL, [
      { field: 'status', value: 'pending', operator: 'ne' },
      { field: 'updatedAt', value: cutoff, operator: 'lt' },
    ])
  }

  async function sendDue(limit: number): Promise<DrainResult> {
    const due = await store.findMany<DeliveryRow>(DELIVERY_MODEL, {
      where: [
        { field: 'status', value: 'pending' },
        { field: 'nextAttemptAt', value: context.now(), operator: 'lte' },
      ],
      limit,
      sortBy: { field: 'nextAttemptAt', direction: 'asc' },
    })
    await Promise.all(due.map(attempt))
    return { attempted: due.length, more: due.length === limit }
  }

  /** Retries and clean-up that ride along with an event, so they need no cron job. */
  async function drain(): Promise<void> {
    const now = context.now().getTime()
    if (now - drainedAt < DRAIN_EVERY) return
    drainedAt = now
    await sendDue(DRAIN_LIMIT)
    if (now - prunedAt < PRUNE_EVERY) return
    prunedAt = now
    await prune()
  }

  async function enqueue(event: AuthEvent): Promise<void> {
    const enabled = [{ field: 'enabled', value: true }]
    const organizationId = organizationOf(event)
    // App endpoints get every event; an organization's only get that organization's.
    const scopes = organizationId === null ? [null] : [null, organizationId]
    const found = await Promise.all(scopes.map((scope) => endpointsOf(context, scope, enabled)))
    const endpoints = found
      .flat()
      .filter((endpoint) => wants(endpoint.events, event.type) && !isAbout(event, endpoint))
    const appPayload = payloadOf(event, settings.includeClientInfo)
    const orgPayload =
      organizationId === null
        ? appPayload
        : payloadOf(event, settings.includeClientInfo, { stripAdminMetadata: true })
    const erasure = ERASURE_EVENTS.has(event.type)
    const adminEvent = isAdminEvent(event)
    const rows = await Promise.all(
      endpoints.map((endpoint) => {
        const scoped = endpoint.organizationId !== null
        const stripActor = scoped && adminEvent
        return withRetry(() =>
          store.create<DeliveryRow>(DELIVERY_MODEL, {
            endpointId: endpoint.id,
            eventType: event.type,
            userId: erasure ? null : (event.userId ?? null),
            actorId: erasure || stripActor ? null : (event.actorId ?? null),
            payload: scoped ? orgPayload : appPayload,
            status: 'pending',
            attempts: 0,
            nextAttemptAt: context.now(),
            leaseUntil: null,
            lastStatus: null,
            lastError: null,
          }),
        )
      }),
    )
    // Not awaited: the rows are stored, so nobody signing in waits for a receiver.
    void context.background('webhook delivery', async () => {
      await Promise.all(rows.map((row) => (row ? attempt(row) : undefined)))
      await drain()
    })
  }

  return {
    enqueue,
    attempt,
    async processDue(limit) {
      await prune()
      return sendDue(limit)
    },
  }
}
