import {
  type FlowBase,
  type FlowState,
  fetchFeatures,
  type ListBase,
  type ListState,
  type UiClient,
  type UiFeatures,
} from '@authward/ui-core'
import { untrack } from 'svelte'
import { createSubscriber } from 'svelte/reactivity'

/** A flow's state that Svelte re-reads on every change. */
export interface Live<T> {
  readonly current: T
}

interface Source<T> {
  readonly get: () => T
  readonly subscribe: (listener: (state: T) => void) => () => void
}

/** Follows whichever flow `read` gives now, and stops listening when nothing reads it. */
export function follow<T>(read: () => Source<T>): Live<T> {
  const subscribers = new WeakMap<object, () => void>()
  return {
    get current() {
      const flow = read()
      const subscribe =
        subscribers.get(flow) ?? createSubscriber((update) => flow.subscribe(() => update()))
      subscribers.set(flow, subscribe)
      subscribe()
      return flow.get()
    },
  }
}

/**
 * Reads a flow's state reactively, and stops listening when the component goes away. Give a
 * function when the flow can be replaced, such as `() => flow` for a `$derived` one.
 */
export function useFlowState<F extends string, S extends string, D>(
  flow: FlowBase<F, S, D> | (() => FlowBase<F, S, D>),
): Live<FlowState<F, S, D>> {
  return follow(typeof flow === 'function' ? flow : () => flow)
}

/** Reads a list flow's state reactively and loads it once in the browser. */
export function useListState<T>(list: ListBase<T> | (() => ListBase<T>)): Live<ListState<T>> {
  const read = typeof list === 'function' ? list : () => list
  useLoad(read)
  return follow(read)
}

/** Loads a request page's flow in the browser, and again when another flow takes its place. */
export function useLoad(read: () => { readonly load: () => Promise<boolean> }): void {
  $effect(() => {
    const now = read()
    untrack(() => void now.load())
  })
}

/**
 * Makes a flow again when `key` changes, for `$derived(remake(key, () => ...))`. With a key
 * from `settingsKey`, an equal value that only looks new keeps the flow and what was typed.
 */
export function remake<T>(_key: string, create: () => T): T {
  return untrack(create)
}

/** Runs `onDone` once each time a flow reaches its `done` step. */
export function useDone(step: () => string, onDone: () => void): void {
  $effect(() => {
    if (step() === 'done') untrack(onDone)
  })
}

/** What the server has on, asked once in the browser unless `given` says it already. */
export function useFeatures(
  client: () => UiClient,
  given: () => Partial<UiFeatures> | undefined,
): Live<Partial<UiFeatures> | undefined> {
  let asked = $state.raw<UiFeatures | null>(null)
  $effect(() => {
    if (given() !== undefined) return
    void fetchFeatures(client()).then((features) => {
      asked = features
    })
  })
  return {
    get current() {
      return given() ?? asked ?? undefined
    },
  }
}
