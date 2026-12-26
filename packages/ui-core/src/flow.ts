import { type ClientError, createStore } from '@authward/client'
import { createCooldown, startTicker, type Ticker } from './cooldown'
import { toFlowError, unexpectedError } from './errors'
import type { FieldErrors, FlowBase, FlowError, FlowState, MessageKey } from './types'
import { check, type Rule } from './validate'

/** What a step's task returns: a client error, or where to go next. */
export type Outcome<F extends string, S extends string, D> =
  | { readonly error: ClientError; readonly retryAfter?: number | undefined }
  | {
      readonly step?: S | undefined
      readonly status?: 'success' | 'idle' | undefined
      readonly notice?: MessageKey | null | undefined
      readonly data?: D | null | undefined
      /** Fields to empty, such as passwords and codes once they've been used. */
      readonly clear?: readonly F[] | undefined
    }

/** Options for one submit. */
export interface RunOptions<F extends string> {
  /** Checks to run first. Nothing is sent while any field fails. */
  readonly rules?: Partial<Record<F, readonly Rule[]>> | undefined
  /** Fields to empty when the server says no, such as a code that was wrong. */
  readonly clearOnError?: readonly F[] | undefined
}

/** The shared engine behind every flow. */
export interface Engine<F extends string, S extends string, D> extends FlowBase<F, S, D> {
  /** Validates, runs `task` once, and moves to the step it returns. */
  readonly run: (options: RunOptions<F>, task: () => Promise<Outcome<F, S, D>>) => Promise<boolean>
  /** Moves on without a submit, such as when a passkey was picked from the browser's autofill. */
  readonly apply: (outcome: Outcome<F, S, D>) => boolean
  /** Shows an error that didn't come from a submit, such as one from the address. */
  readonly showError: (error: FlowError) => void
  /** Shows a wait in `resendIn`, counting down with `secondsLeft`. Call it after sending. */
  readonly countDown: (secondsLeft: () => number) => void
  /** Changes the step without sending anything, such as "use a backup code instead". */
  readonly goTo: (step: S, data?: D | null) => void
}

function emptied<F extends string>(
  values: Record<F, string>,
  fields: readonly F[],
): Record<F, string> {
  const next = { ...values }
  for (const field of fields) next[field] = ''
  return next
}

function issueErrors<F extends string>(
  error: ClientError,
  values: Record<F, string>,
): FieldErrors<F> {
  const errors: FieldErrors<F> = {}
  for (const issue of error.issues ?? []) {
    const field = String(issue.path[0] ?? '') as F
    if (field in values && !errors[field]) errors[field] = 'fields.invalid'
  }
  return errors
}

/**
 * Creates a flow engine. It refuses a second submit while one is in flight, ignores an
 * answer that arrives after `reset`, and never keeps raw server messages in state.
 */
export function createEngine<F extends string, S extends string, D = unknown>(
  step: S,
  values: Record<F, string>,
  data: D | null = null,
): Engine<F, S, D> {
  const initial: FlowState<F, S, D> = {
    step,
    status: 'idle',
    values,
    fieldErrors: {},
    error: null,
    notice: null,
    data,
    resendIn: 0,
  }
  const store = createStore<FlowState<F, S, D>>(initial)
  let generation = 0
  const patch = (next: Partial<FlowState<F, S, D>>): void => store.set({ ...store.get(), ...next })

  let resend: Ticker | undefined
  let retry: Ticker | undefined
  const countDown = (secondsLeft: () => number): void => {
    resend?.stop()
    resend = startTicker(secondsLeft, (resendIn) => patch({ resendIn }))
  }
  /** Counts a refused submit's wait down, and clears the error when it is over. */
  const countRetry = (seconds: number): void => {
    const code = store.get().error?.code
    const wait = createCooldown(seconds)
    wait.start()
    retry = startTicker(wait.secondsLeft, (retryIn) => {
      const { error } = store.get()
      if (!error || error.code !== code) return retry?.stop()
      patch(retryIn > 0 ? { error: { ...error, retryIn } } : { error: null, status: 'idle' })
    })
  }

  const settle = (outcome: Outcome<F, S, D>, options: RunOptions<F>): boolean => {
    const state = store.get()
    if ('error' in outcome) {
      const error = toFlowError(outcome.error, outcome.retryAfter)
      patch({
        status: 'error',
        error,
        fieldErrors: issueErrors(outcome.error, state.values),
        values: emptied(state.values, options.clearOnError ?? []),
      })
      if (error.retryAfter) countRetry(error.retryAfter)
      return false
    }
    patch({
      step: outcome.step ?? state.step,
      status: outcome.status ?? 'success',
      notice: outcome.notice ?? null,
      data: outcome.data === undefined ? state.data : outcome.data,
      values: emptied(state.values, outcome.clear ?? []),
      fieldErrors: {},
      error: null,
    })
    return true
  }

  const run: Engine<F, S, D>['run'] = async (options, task) => {
    const state = store.get()
    if (state.status === 'submitting') return false
    const fieldErrors = check(state.values, options.rules ?? {})
    if (Object.keys(fieldErrors).length > 0) {
      const error = { code: 'VALIDATION_ERROR', status: 0, message: 'errors.checkFields' }
      patch({ status: 'error', fieldErrors, error, notice: null })
      return false
    }
    const mine = ++generation
    retry?.stop()
    patch({ status: 'submitting', error: null, notice: null })
    let outcome: Outcome<F, S, D>
    try {
      outcome = await task()
    } catch {
      if (mine === generation) patch({ status: 'error', error: unexpectedError() })
      return false
    }
    return mine === generation ? settle(outcome, options) : false
  }

  return {
    store,
    get: () => store.get(),
    subscribe: (listener) => store.subscribe(listener),
    setField(field, value) {
      const state = store.get()
      const fieldErrors: FieldErrors<F> = { ...state.fieldErrors }
      delete fieldErrors[field]
      patch({ values: { ...state.values, [field]: value }, fieldErrors })
    },
    reset() {
      generation += 1
      resend?.stop()
      retry?.stop()
      store.set(initial)
    },
    goTo(next, data) {
      patch({
        step: next,
        status: 'idle',
        error: null,
        notice: null,
        fieldErrors: {},
        ...(data === undefined ? {} : { data }),
      })
    },
    run,
    countDown,
    showError: (error) => patch({ status: 'error', error }),
    apply: (outcome) => settle(outcome, {}),
  }
}

/** The public part of an engine, so flows don't hand out `run` and `goTo`. */
export function baseOf<F extends string, S extends string, D>(
  engine: Engine<F, S, D>,
): FlowBase<F, S, D> {
  return {
    store: engine.store,
    get: engine.get,
    subscribe: engine.subscribe,
    setField: engine.setField,
    reset: engine.reset,
  }
}
