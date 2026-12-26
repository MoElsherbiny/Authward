import { onScopeDispose, type Ref, shallowRef } from 'vue'
import {
  type AuthClient,
  type AuthClientOptions,
  createAuthClient as createBase,
} from './create-client'
import type { SessionOf } from './path-types'
import { type SessionState, type SessionStore, startingState } from './session-store'
import { withExtras } from './with-extras'

/** The client with a Vue composable for the session. */
export type VueAuthClient<A> = AuthClient<A> & {
  /**
   * The current session as a read-only ref. Updates in this tab and others. Pass the session a
   * Nuxt server route already read, or `null`, and the first render shows it.
   */
  readonly useSession: (initial?: SessionOf<A> | null) => Readonly<Ref<SessionState<SessionOf<A>>>>
}

/** Reads a session store in a Vue `setup` or effect scope. `initial` is a session the server read. */
export function useSessionStore<S>(
  store: SessionStore<S>,
  initial?: S | null,
): Readonly<Ref<SessionState<S>>> {
  const state = shallowRef(startingState(store, initial))
  const stop = store.subscribe((value) => {
    state.value = value
  })
  onScopeDispose(stop, true)
  return state
}

/**
 * Creates the client for Vue and Nuxt.
 * @example
 * const session = authClient.useSession()
 * // In the template: {{ session.data?.user.email }}
 */
export function createAuthClient<A = unknown>(options: AuthClientOptions = {}): VueAuthClient<A> {
  const client = createBase<A>(options)
  return withExtras(client, {
    useSession: (initial?: SessionOf<A> | null) => useSessionStore(client.$session, initial),
  })
}
