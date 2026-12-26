import { afterRenderEffect, computed, effect, type Signal, signal, untracked } from '@angular/core'
import {
  type FlowBase,
  type FlowState,
  fetchFeatures,
  type ListBase,
  type ListState,
  settingsKey,
  type UiClient,
  type UiFeatures,
} from '@authward/ui-core'

interface Source<T> {
  readonly get: () => T
  readonly subscribe: (listener: (state: T) => void) => () => void
}

/**
 * Makes a flow, and makes it again when one of the `settings` it was made from changes by
 * value. An equal value that only looks new keeps the flow and everything typed so far.
 */
export function keyedFlow<T>(settings: () => readonly unknown[], create: () => T): Signal<T> {
  const key = computed(() => settingsKey(...settings()))
  return computed(() => {
    key()
    return untracked(create)
  })
}

/** Follows whichever source the signal gives now. Stops when the component is destroyed. */
export function follow<T>(source: Signal<Source<T>>): Signal<T> {
  const version = signal(0)
  effect((onCleanup) => {
    const flow = source()
    onCleanup(flow.subscribe(() => version.update((count) => count + 1)))
  })
  return computed(() => {
    version()
    return source().get()
  })
}

/**
 * Follows a flow's state as a signal, and stops listening when the component is destroyed.
 * Call it while a component is being created. A flow in a signal can be replaced.
 */
export function flowState<F extends string, S extends string, D>(
  flow: FlowBase<F, S, D> | Signal<FlowBase<F, S, D>>,
): Signal<FlowState<F, S, D>> {
  return follow(typeof flow === 'function' ? flow : signal(flow))
}

/** Runs a request page's `load` in the browser, and again when another flow takes its place. */
export function loadOnce(flow: Signal<{ readonly load: () => Promise<boolean> }>): void {
  afterRenderEffect(() => {
    const now = flow()
    untracked(() => void now.load())
  })
}

/** Follows a list flow's state as a signal and loads the list once, in the browser. */
export function listState<T>(list: ListBase<T> | Signal<ListBase<T>>): Signal<ListState<T>> {
  const source = typeof list === 'function' ? list : signal(list)
  loadOnce(source)
  return follow(source)
}

/** Runs `onDone` once each time a flow reaches its `done` step. */
export function onDone(state: Signal<{ readonly step: string }>, run: () => void): void {
  const done = computed(() => state().step === 'done')
  effect(() => {
    if (done()) untracked(run)
  })
}

/** What the server has on, asked once in the browser unless `given` says it already. */
export function serverFeatures(
  client: Signal<UiClient>,
  given: Signal<Partial<UiFeatures> | undefined>,
): Signal<Partial<UiFeatures> | undefined> {
  const asked = signal<UiFeatures | null>(null)
  afterRenderEffect(() => {
    if (given() !== undefined) return
    const now = client()
    untracked(() => void fetchFeatures(now).then((features) => asked.set(features)))
  })
  return computed(() => given() ?? asked() ?? undefined)
}
