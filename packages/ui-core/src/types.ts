import type { Store } from '@authward/client'
import type { UiMessageKey } from './strings'

/** Where a flow is in its current step. */
export type FlowStatus = 'idle' | 'submitting' | 'success' | 'error'

/**
 * A message key such as `errors.invalidCredentials`. Your own keys are fine too, when your
 * locale has them.
 */
export type MessageKey = UiMessageKey | (string & {})

/** A failure a view can show. `message` is a key, never raw server text. */
export interface FlowError {
  readonly code: string
  readonly status: number
  readonly message: MessageKey
  /** Seconds to wait before trying again, when the server said so. */
  readonly retryAfter?: number | undefined
  /** The same wait, counting down to 0. The error clears itself then. */
  readonly retryIn?: number | undefined
}

/** Errors per field, as message keys. */
export type FieldErrors<F extends string> = Partial<Record<F, MessageKey>>

/** The state every flow exposes. Views render from it and nothing else. */
export interface FlowState<F extends string, S extends string, D = unknown> {
  readonly step: S
  readonly status: FlowStatus
  readonly values: Readonly<Record<F, string>>
  readonly fieldErrors: FieldErrors<F>
  readonly error: FlowError | null
  /** A notice key to show after success, such as `notices.resetSent`. */
  readonly notice: MessageKey | null
  /** Data the step produced, such as the methods a two-factor challenge allows. */
  readonly data: D | null
  /** Seconds until a code or link can be sent again. Counts down by itself. */
  readonly resendIn: number
}

/** What every flow has: a store to read, a field setter and a reset. */
export interface FlowBase<F extends string, S extends string, D = unknown> {
  readonly store: Store<FlowState<F, S, D>>
  readonly get: () => FlowState<F, S, D>
  readonly subscribe: (listener: (state: FlowState<F, S, D>) => void) => () => void
  /** Sets one field and clears its error. */
  readonly setField: (field: F, value: string) => void
  /** Goes back to the first step and clears every value. */
  readonly reset: () => void
}
