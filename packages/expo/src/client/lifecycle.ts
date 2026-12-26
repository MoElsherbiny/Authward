/** The app's foreground state, as React Native reports it. */
export type AppStateStatus = 'active' | 'background' | 'inactive' | 'unknown' | 'extension'

/** The parts of React Native's `AppState` used here: pass `AppState` from `react-native`. */
export interface AppStateModule {
  readonly currentState?: AppStateStatus | string | null
  addEventListener(type: 'change', listener: (state: AppStateStatus) => void): { remove(): void }
}

/**
 * Calls `onActive` each time the app comes back to the foreground, and `onBackground` when it
 * leaves. Returns the function that stops listening.
 */
export function watchForeground(
  appState: AppStateModule,
  handlers: { readonly onActive: () => void; readonly onBackground?: () => void },
): () => void {
  let previous = appState.currentState ?? 'unknown'
  const subscription = appState.addEventListener('change', (next) => {
    if (next === 'active' && previous !== 'active') handlers.onActive()
    if (next === 'background' && previous !== 'background') handlers.onBackground?.()
    previous = next
  })
  return () => subscription.remove()
}
