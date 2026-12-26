import { DestroyRef, inject, type Signal, signal } from '@angular/core'
import type { SessionOf, SessionState, SessionStore } from '@authward/client'
import { AUTH_CLIENT, AUTHWARD_CONFIG } from './provide'

/**
 * The current session as a signal. Call it in a component, a service or any injection
 * context; it stops listening when that context is destroyed. Pass your server's type.
 * @example
 * readonly session = injectSession<typeof auth>()
 * // In the template: {{ session().data?.user.email }}
 */
export function injectSession<A = unknown>(): Signal<SessionState<SessionOf<A>>> {
  const store = inject(AUTH_CLIENT).$session as SessionStore<SessionOf<A>>
  const state = signal(store.get())
  const stop = store.subscribe((value) => state.set(value))
  inject(DestroyRef).onDestroy(stop)
  // A server render keeps no listeners, so a client made for this request is asked directly.
  if (inject(AUTHWARD_CONFIG).perRequest && store.get().isPending)
    void store.refetch().then(() => state.set(store.get()))
  return state.asReadonly()
}

/**
 * Resolves with a session state that is safe to decide on: loaded, signed out or failed. It
 * waits for a check that is already running, such as the one right after a sign-in.
 */
export async function sessionReady<S>(store: SessionStore<S>): Promise<SessionState<S>> {
  const { isPending, isRefetching } = store.get()
  if (isPending || isRefetching) await store.refetch()
  return store.get()
}
