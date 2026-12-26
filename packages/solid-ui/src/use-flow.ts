import {
  type FlowBase,
  type FlowState,
  fetchFeatures,
  type ListBase,
  type ListState,
  type UiClient,
  type UiFeatures,
} from '@authward/ui-core'
import { type Accessor, createEffect, createSignal, onCleanup, onSettled } from 'solid-js'

/** Reads a flow's state as a signal that updates on every change, and stops listening on cleanup. */
export function useFlowState<F extends string, S extends string, D>(
  flow: FlowBase<F, S, D>,
): Accessor<FlowState<F, S, D>> {
  const [state, setState] = createSignal(flow.get(), { equals: false })
  onCleanup(flow.subscribe((next) => setState(() => next)))
  return state
}

/** Reads a list flow's state as a signal, loads it once on mount, and updates on every change. */
export function useListState<T>(list: ListBase<T>): Accessor<ListState<T>> {
  const [state, setState] = createSignal(list.get(), { equals: false })
  onCleanup(list.subscribe((next) => setState(() => next)))
  onSettled(() => {
    void list.load()
  })
  return state
}

/** Runs `onDone` once each time a flow reaches its `done` step. */
export function useDone(step: Accessor<string>, onDone: () => void): void {
  createEffect(step, (now) => {
    if (now === 'done') onDone()
  })
}

/** What the server has on, asked once in the browser unless `given` says it already. */
export function useFeatures(
  client: UiClient,
  given: Accessor<Partial<UiFeatures> | undefined>,
): Accessor<Partial<UiFeatures> | undefined> {
  const [asked, setAsked] = createSignal<UiFeatures | null>(null)
  onSettled(() => {
    if (given() === undefined) void fetchFeatures(client).then((features) => setAsked(features))
  })
  return () => given() ?? asked() ?? undefined
}
