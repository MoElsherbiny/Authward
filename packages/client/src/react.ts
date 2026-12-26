'use client'

import { useCallback, useMemo, useSyncExternalStore } from 'react'
import {
  type AuthClient,
  type AuthClientOptions,
  createAuthClient as createBase,
} from './create-client'
import type { SessionOf } from './path-types'
import { PENDING, type SessionState, type SessionStore, settledState } from './session-store'
import { withExtras } from './with-extras'

/** The client with a React hook for the session. */
export type ReactAuthClient<A> = AuthClient<A> & {
  /**
   * The current session. Re-renders when it changes, in this tab or another. Pass the session
   * a server component already read, or `null`, and the first render shows it.
   */
  readonly useSession: (initial?: SessionOf<A> | null) => SessionState<SessionOf<A>>
}

/** Reads a session store inside a React component. `initial` is a session the server read. */
export function useSessionStore<S>(store: SessionStore<S>, initial?: S | null): SessionState<S> {
  // Hydration must see exactly what the server rendered, whatever the store holds by then.
  const first = useMemo(() => settledState(initial), [initial])
  const subscribe = useCallback(
    (listener: () => void) => {
      if (initial !== undefined) store.hydrate(initial)
      return store.subscribe(listener)
    },
    [store, initial],
  )
  const read = (): SessionState<S> => {
    const state = store.get()
    return state === PENDING ? first : state
  }
  return useSyncExternalStore(subscribe, read, () => first)
}

/**
 * Creates the client for React, React Native and Next.js client components.
 * @example
 * export const authClient = createAuthClient<typeof auth>()
 * const { data, isPending } = authClient.useSession()
 */
export function createAuthClient<A = unknown>(options: AuthClientOptions = {}): ReactAuthClient<A> {
  const client = createBase<A>(options)
  // The hook is made once per client, and clients live at module level, so it stays stable.
  // biome-ignore lint/correctness/noComponentHookFactories: one hook per client, like a module-level hook
  const useSession = (initial?: SessionOf<A> | null): SessionState<SessionOf<A>> =>
    useSessionStore(client.$session, initial)
  return withExtras(client, { useSession })
}
