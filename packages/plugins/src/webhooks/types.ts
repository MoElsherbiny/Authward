import type { FetchFn } from '@authward/core'
import type { ResolveHost } from '../shared/public-address'

/** Options for the `webhooks` plugin. */
export interface WebhooksOptions {
  /** Endpoints the app, and each organization, may have. Default 10. */
  readonly maximumEndpoints?: number
  /** Seconds to wait before each retry. Default 30 s, 2 min, 10 min, 1 h, 6 h and 24 h. */
  readonly retrySchedule?: readonly number[]
  /** Milliseconds to wait for an endpoint to answer. Default 10 000, at most 30 000. */
  readonly timeout?: number
  /** Hosts endpoints may use, with their subdomains. Default any public host. */
  readonly allowedHosts?: readonly string[]
  /** Also allow `http://localhost` and `http://127.0.0.1`, for development only. */
  readonly allowLocalhost?: boolean
  /** Send the client IP address and user agent. Off by default: they are personal data. */
  readonly includeClientInfo?: boolean
  /**
   * Turns an endpoint off after this many deliveries in a row ran out of retries, so a receiver
   * that is gone doesn't cost a full schedule per event. Default 20. `false` never does.
   */
  readonly disableAfter?: number | false
  /**
   * The fetch deliveries go through. Pass one that uses an egress proxy to block private
   * networks even when a public host name resolves to one. Default the auth's `fetch`.
   */
  readonly fetch?: FetchFn
  /**
   * Looks up an endpoint's host before each delivery; any private address (such as
   * `127.0.0.1`, `10.0.0.5` or the cloud metadata address) stops it. Default: the system's DNS
   * on Node.js, and elsewhere DNS over HTTPS at `cloudflare-dns.com` through the auth's `fetch`. `null` turns the lookup off, for a
   * `fetch` that already goes through an egress proxy that blocks private networks.
   */
  readonly resolveHost?: ResolveHost | null
  /** Days to keep finished deliveries. Default 30. */
  readonly retentionDays?: number
}

/** A webhook endpoint as the API returns it. The secret is never returned again. */
export interface WebhookEndpoint {
  readonly id: string
  /** The organization whose events it gets, or `null` for every event in the app. */
  readonly organizationId: string | null
  readonly url: string
  /** Event types, `user.*` style prefixes, or `*` for every event. */
  readonly events: string[]
  readonly description: string | null
  readonly enabled: boolean
  /** `failing` when it was turned off after too many failed deliveries in a row. */
  readonly disabledReason: 'failing' | null
  /** The first characters of the secret, to tell secrets apart. */
  readonly secretStart: string
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** Where one event stands for one endpoint. */
export type WebhookDeliveryStatus = 'pending' | 'succeeded' | 'dead'

/** One event sent, or to be sent, to one endpoint. */
export interface WebhookDelivery {
  readonly id: string
  readonly endpointId: string
  readonly eventType: string
  readonly status: WebhookDeliveryStatus
  readonly attempts: number
  readonly nextAttemptAt: Date | null
  /** The HTTP status of the last answer, or `null` when there was none. */
  readonly lastStatus: number | null
  /** `timeout`, `network`, `redirect`, `status`, `dns`, `blocked`, `disabled` or `secret`. Never the body. */
  readonly lastError: string | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** The JSON body every endpoint receives. */
export interface WebhookPayload {
  /** The delivery id, also sent as `webhook-id`. The same on every retry. */
  readonly id: string
  readonly type: string
  readonly timestamp: string
  readonly data: {
    readonly userId: string | null
    readonly actorId: string | null
    readonly sessionId: string | null
    readonly organizationId: string | null
    readonly detail: Record<string, unknown>
    readonly ipAddress?: string | null
    readonly userAgent?: string | null
  }
}
