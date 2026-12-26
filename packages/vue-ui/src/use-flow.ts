import {
  type FlowBase,
  type FlowState,
  fetchFeatures,
  type ListBase,
  type ListState,
  type UiClient,
  type UiFeatures,
} from '@authward/ui-core'
import { onMounted, onScopeDispose, type ShallowRef, shallowRef, watch } from 'vue'

/** Reads a flow's state as a ref that updates on every change, and stops listening on unmount. */
export function useFlowState<F extends string, S extends string, D>(
  flow: FlowBase<F, S, D>,
): Readonly<ShallowRef<FlowState<F, S, D>>> {
  const state = shallowRef(flow.get())
  onScopeDispose(
    flow.subscribe((next) => {
      state.value = next
    }),
  )
  return state
}

/** Reads a list flow's state as a ref, loads it once on mount, and updates on every change. */
export function useListState<T>(list: ListBase<T>): Readonly<ShallowRef<ListState<T>>> {
  const state = shallowRef(list.get())
  onScopeDispose(
    list.subscribe((next) => {
      state.value = next
    }),
  )
  onMounted(() => {
    void list.load()
  })
  return state
}

/** Runs `onDone` once each time a flow reaches its `done` step. */
export function useDone(
  state: Readonly<ShallowRef<{ readonly step: string }>>,
  onDone: () => void,
): void {
  watch(
    () => state.value.step,
    (step) => {
      if (step === 'done') onDone()
    },
  )
}

/** What the server has on, asked once in the browser unless `given` says it already. */
export function useFeatures(
  client: UiClient,
  given: () => Partial<UiFeatures> | undefined,
): () => Partial<UiFeatures> | undefined {
  const asked = shallowRef<UiFeatures | null>(null)
  onMounted(async () => {
    if (given() === undefined) asked.value = await fetchFeatures(client)
  })
  return () => given() ?? asked.value ?? undefined
}
