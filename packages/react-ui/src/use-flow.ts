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
import { useEffect, useState, useSyncExternalStore } from 'react'

/**
 * Creates a flow once, and again when one of the `settings` it was made from changes by
 * value. An equal value that only looks new, such as an inline array, keeps the flow and
 * everything typed so far.
 */
export function useFlowInstance<T>(create: () => T, ...settings: readonly unknown[]): T {
  const key = settingsKey(...settings)
  const [held, setHeld] = useState(() => ({ key, flow: create() }))
  if (held.key === key) return held.flow
  const next = { key, flow: create() }
  setHeld(next)
  return next.flow
}

/** Reads a flow's state and re-renders when it changes. */
export function useFlowState<F extends string, S extends string, D>(
  flow: FlowBase<F, S, D>,
): FlowState<F, S, D> {
  return useSyncExternalStore(flow.subscribe, flow.get, flow.get)
}

/** Reads a list flow's state, loads it once on mount, and re-renders when it changes. */
export function useListState<T>(list: ListBase<T>): ListState<T> {
  useEffect(() => {
    void list.load()
  }, [list])
  return useSyncExternalStore(list.subscribe, list.get, list.get)
}

/** Runs `onDone` once each time a flow reaches its `done` step. */
export function useDone(step: string, onDone: (() => void) | undefined): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new callback must not run it again
  useEffect(() => {
    if (step === 'done') onDone?.()
  }, [step])
}

/** What the server has on: the value given, or else its own answer once it arrives. */
export function useFeatures(
  client: UiClient,
  given: Partial<UiFeatures> | undefined,
): Partial<UiFeatures> | undefined {
  const [asked, setAsked] = useState<UiFeatures | null>(null)
  const ask = given === undefined
  useEffect(() => {
    if (!ask) return
    let live = true
    void fetchFeatures(client).then((features) => live && setAsked(features))
    return () => {
      live = false
    }
  }, [client, ask])
  return given ?? asked ?? undefined
}
