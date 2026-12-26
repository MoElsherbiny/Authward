import type { Keyring } from '../crypto/keyring'
import type { SchemaDescription } from '../domain/schema'
import type { EventBus } from '../events/event-bus'
import type { Logger } from '../logger/logger'
import type { AuthOptions, ResolvedOptions } from '../options/types'
import type { SessionManager } from '../session/session-manager'
import type { Adapter } from '../storage/adapter'
import type { DataStore } from '../storage/data-store'

/**
 * Everything endpoints and plugins share: options, storage, keys and the logger.
 * Read it as `ctx.context` in an endpoint, or `auth.$context` on the server.
 */
export interface AuthContext {
  /** The options as passed to `createAuth`. */
  readonly options: AuthOptions
  /** The options after validation, with defaults filled in. */
  readonly resolved: ResolvedOptions
  readonly appName: string
  /** The configured public URL, or `undefined` when it is read from each request. */
  readonly baseURL: string | undefined
  readonly basePath: string
  readonly trustedOrigins: readonly string[]
  /** Model-aware storage with hooks. Prefer this to the raw adapter. */
  readonly store: DataStore
  /** Creates, finds, refreshes and revokes sessions, wherever they are stored. */
  readonly sessions: SessionManager
  readonly adapter: Adapter
  /** Every model, including plugin models and fields. */
  readonly schema: SchemaDescription
  readonly logger: Logger
  /** Purpose-bound keys derived from the secret. */
  readonly keyring: Keyring
  /** Makes a new record id, or `undefined` when the database assigns ids. */
  readonly generateId: (() => string) | undefined
  /** Sends security events to `onEvent` and plugin listeners. Use `emitEvent` in endpoints. */
  readonly events: EventBus
  /**
   * Runs work the response does not depend on, such as sending an email. With
   * `advanced.waitUntil` it runs after the response; otherwise this waits for it, so a host
   * that stops after the response can't lose it. Errors are logged, never thrown.
   * @param label names the work in the log
   */
  background(label: string, work: () => unknown): Promise<void>
  /** The current time. Tests can replace it. */
  readonly now: () => Date
}
