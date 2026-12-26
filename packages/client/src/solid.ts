import { type Accessor, createSignal, onCleanup } from 'solid-js'
import {
  type AuthClient,
  type AuthClientOptions,
  createAuthClient as createBase,
} from './create-client'
import type { SessionOf } from './path-types'
import { type SessionState, type SessionStore, startingState } from './session-store'
import { withExtras } from './with-extras'

/** The client with a Solid primitive for the session. */
export type SolidAuthClient<A> = AuthClient<A> & {
  /**
   * The current session as an accessor. Updates in this tab and others. Pass the session the
   * server already read, or `null`, and the first render shows it.
   */
  readonly useSession: (initial?: SessionOf<A> | null) => Accessor<SessionState<SessionOf<A>>>
}

/** Reads a session store in a Solid component or root. `initial` is a session the server read. */
export function useSessionStore<S>(
  store: SessionStore<S>,
  initial?: S | null,
): Accessor<SessionState<S>> {
  const [state, setState] = createSignal(startingState(store, initial), { equals: false })
  const stop = store.subscribe((value) => {
    setState(() => value)
  })
  onCleanup(stop)
  return state
}

/**
 * Creates the client for Solid and SolidStart.
 * @example
 * const session = authClient.useSession()
 * // In JSX: <Show when={session().data}>Signed in</Show>
 */
export function createAuthClient<A = unknown>(options: AuthClientOptions = {}): SolidAuthClient<A> {
  const client = createBase<A>(options)
  return withExtras(client, {
    useSession: (initial?: SessionOf<A> | null) => useSessionStore(client.$session, initial),
  })
}
