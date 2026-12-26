import { type ClientError, type ClientResult, createStore, type Store } from '@authward/client'
import { toFlowError, unexpectedError } from './errors'
import type { FlowError, MessageKey } from './types'

/** Where a list is: not loaded, loading, shown, or failed. */
export type ListStatus = 'idle' | 'loading' | 'ready' | 'error'

/** The state of a list screen, such as sessions or passkeys. */
export interface ListState<T> {
  readonly status: ListStatus
  readonly items: readonly T[]
  /** The id of the item an action is running on, so views can show it as busy. */
  readonly pending: string | null
  readonly error: FlowError | null
  readonly notice: MessageKey | null
}

/** What every list flow has. */
export interface ListBase<T> {
  readonly store: Store<ListState<T>>
  readonly get: () => ListState<T>
  readonly subscribe: (listener: (state: ListState<T>) => void) => () => void
  /** Loads the list again from the server. */
  readonly load: () => Promise<boolean>
}

/** The engine behind list flows. */
export interface ListEngine<T> extends ListBase<T> {
  /** Runs one action on `id`. A second action while one runs is refused. */
  readonly act: (
    id: string,
    task: () => Promise<ClientResult<unknown>>,
    then: { readonly notice?: MessageKey; readonly reload?: boolean },
  ) => Promise<boolean>
  /** Reports a failure found before sending, such as a check that failed. */
  readonly fail: (message: MessageKey) => void
}

/** Creates a list engine that loads with `fetchItems` and never keeps raw server text. */
export function createList<T>(
  fetchItems: () => Promise<ClientResult<readonly T[]>>,
): ListEngine<T> {
  const store = createStore<ListState<T>>({
    status: 'idle',
    items: [],
    pending: null,
    error: null,
    notice: null,
  })
  let generation = 0
  const patch = (next: Partial<ListState<T>>): void => store.set({ ...store.get(), ...next })
  const failed = (error: ClientError | null): void =>
    patch({ pending: null, error: error ? toFlowError(error) : unexpectedError() })

  const load = async (): Promise<boolean> => {
    const mine = ++generation
    patch({ status: 'loading', error: null })
    try {
      const result = await fetchItems()
      if (mine !== generation) return false
      if (result.error) {
        patch({ status: 'error', error: toFlowError(result.error) })
        return false
      }
      patch({ status: 'ready', items: Array.isArray(result.data) ? result.data : [] })
      return true
    } catch {
      if (mine === generation) patch({ status: 'error', error: unexpectedError() })
      return false
    }
  }

  const act: ListEngine<T>['act'] = async (id, task, then) => {
    if (store.get().pending !== null) return false
    patch({ pending: id, error: null, notice: null })
    try {
      const result = await task()
      if (result.error) {
        failed(result.error)
        return false
      }
    } catch {
      failed(null)
      return false
    }
    patch({ pending: null, notice: then.notice ?? null })
    if (then.reload !== false) await load()
    return true
  }

  return {
    store,
    get: () => store.get(),
    subscribe: (listener) => store.subscribe(listener),
    load,
    act,
    fail: (message) => patch({ error: { code: 'VALIDATION_ERROR', status: 0, message } }),
  }
}

/** The public part of a list engine. */
export function listBaseOf<T>(engine: ListEngine<T>): ListBase<T> {
  return { store: engine.store, get: engine.get, subscribe: engine.subscribe, load: engine.load }
}
