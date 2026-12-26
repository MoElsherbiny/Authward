import {
  type AuthClient,
  type AuthClientOptions,
  createAuthClient as createBase,
} from './create-client'
import type { SessionOf } from './path-types'
import type { SessionState, SessionStore } from './session-store'
import { withExtras } from './with-extras'

/** A Svelte readable store: `$session` works in components. */
export interface Readable<T> {
  subscribe(run: (value: T) => void): () => void
}

/** The client with a Svelte store for the session. */
export type SvelteAuthClient<A> = AuthClient<A> & {
  /** The current session. Use it as `$session` in a component. */
  readonly session: Readable<SessionState<SessionOf<A>>>
}

/** Wraps a session store in the Svelte store contract, which sends the value at once. */
export function toReadable<S>(store: SessionStore<S>): Readable<SessionState<S>> {
  return {
    subscribe(run) {
      const stop = store.subscribe(run)
      run(store.get())
      return stop
    },
  }
}

/**
 * Creates the client for Svelte and SvelteKit.
 * @example
 * const session = authClient.session
 * // In a component: {#if $session.data}Hi {$session.data.user.name}{/if}
 */
export function createAuthClient<A = unknown>(
  options: AuthClientOptions = {},
): SvelteAuthClient<A> {
  const client = createBase<A>(options)
  return withExtras(client, { session: toReadable(client.$session) })
}
