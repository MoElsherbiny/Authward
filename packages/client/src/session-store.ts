import type { ClientError, ClientResult } from './fetch-types'
import { reviveDates } from './revive'
import { createStore, type Store } from './store'
import { createTabChannel } from './tab-channel'

/** The session state every binding exposes. */
export interface SessionState<S> {
  /** The signed-in session and user, or `null` when signed out. */
  readonly data: S | null
  /** Why the last load failed. `data` keeps its earlier value then, unless the server said 401. */
  readonly error: ClientError | null
  /** True until the first answer arrives. Later loads set `isRefetching` instead. */
  readonly isPending: boolean
  /** True while a load runs after the first answer. */
  readonly isRefetching: boolean
}

/** What is already known about a change, so the store need not wait for the server. */
export interface SessionChange<S> {
  /** The new session, or `null` after sign-out. Shown at once, then checked with the server. */
  readonly data?: S | null
  /** Set `isPending` until the check is done, when somebody signed in but no session came back. */
  readonly pending?: boolean
}

/** The session store with its controls. */
export interface SessionStore<S> extends Store<SessionState<S>> {
  /** Asks the server again. Concurrent calls share one request. */
  refetch(): Promise<void>
  /**
   * Call this after the session changed. Starts a new request even when one is running, since
   * that one may carry the old answer, and tells every other open tab.
   */
  notifyChange(change?: SessionChange<S>): Promise<void>
  /**
   * Fills the store with a session the server already read, so the first render shows it. Does
   * nothing on the server, where one store can serve many visitors, or once a load finished.
   */
  hydrate(session: S | null): void
  /** Stops listening to tabs and window focus. */
  dispose(): void
}

/** What the session store needs from its surroundings. */
export interface SessionStoreConfig<S> {
  readonly load: () => Promise<ClientResult<S | null>>
  /** Refetch when the window gets focus again. Default `true` in browsers. */
  readonly refetchOnFocus?: boolean
  /** The `BroadcastChannel` name shared by tabs. */
  readonly channel?: string
  /** Treat this as an app even without a page, such as a client made for one server render. */
  readonly loadOnServer?: boolean
}

/** The state before the first answer, which is also what server renders show. */
export const PENDING: SessionState<never> = {
  data: null,
  error: null,
  isPending: true,
  isRefetching: false,
}

/** The state of a session the server already read, or {@link PENDING} without one. */
export function settledState<S>(session: S | null | undefined): SessionState<S> {
  if (session === undefined) return PENDING
  return { ...PENDING, data: reviveDates(session), isPending: false }
}

/**
 * What a binding shows first. `initial` also fills the store in the browser; on the server it
 * stays with this one render, so visitors never see each other's session.
 */
export function startingState<S>(
  store: SessionStore<S>,
  initial: S | null | undefined,
): SessionState<S> {
  if (initial !== undefined) store.hydrate(initial)
  const state = store.get()
  return state.isPending ? settledState(initial) : state
}

function isApp(): boolean {
  if (typeof document !== 'undefined') return true
  return (globalThis.navigator as { product?: string } | undefined)?.product === 'ReactNative'
}

/**
 * Creates the reactive session store. It loads lazily on the first subscriber, keeps
 * tabs in step through `BroadcastChannel`, and refetches when the window regains focus.
 * During a server render it never loads and keeps no listeners.
 */
export function createSessionStore<S>(config: SessionStoreConfig<S>): SessionStore<S> {
  const store = createStore<SessionState<S>>(PENDING)
  const active = config.loadOnServer === true || isApp()
  let current: Promise<void> | undefined
  let generation = 0
  let started = false

  const apply = (result: ClientResult<S | null>): void => {
    const { data } = store.get()
    const error = result.error
    // Only the server can say that nobody is signed in. Being offline doesn't sign anyone out.
    const next = error ? (error.status === 401 ? null : data) : (result.data ?? null)
    store.set({ data: next, error, isPending: false, isRefetching: false })
  }

  const load = async (mine: number): Promise<void> => {
    let result: ClientResult<S | null>
    try {
      result = await config.load()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The request failed.'
      result = { data: null, error: { status: 0, code: 'NETWORK_ERROR', message } }
    }
    // A newer load replaced this one. Its answer is older than the change, so wait for the new one.
    if (mine !== generation) return current
    current = undefined
    apply(result)
  }

  const start = (change?: SessionChange<S>): Promise<void> => {
    generation += 1
    const state = store.get()
    const known = change?.data !== undefined
    const data = change?.data === undefined ? state.data : change.data
    const isPending = !known && (state.isPending || (change?.pending === true && data === null))
    current = load(generation)
    store.set({ data, error: known ? null : state.error, isPending, isRefetching: !isPending })
    return current
  }
  const refetch = (): Promise<void> => current ?? start()

  const tabs = createTabChannel(config.channel ?? 'authward', () => {
    if (started) void start()
  })
  const doc = config.refetchOnFocus === false ? undefined : globalThis.document
  const onVisible = (): void => {
    if (doc?.visibilityState === 'visible') void refetch()
  }

  return {
    ...store,
    subscribe(listener) {
      // A server render never unsubscribes, so listeners would pile up in a shared client.
      if (!active) return () => {}
      const stop = store.subscribe(listener)
      if (!started) {
        started = true
        tabs.open()
        doc?.addEventListener('visibilitychange', onVisible)
        void refetch()
      }
      return stop
    },
    refetch,
    async notifyChange(change) {
      if (active) tabs.post()
      await start(change)
    },
    hydrate(session) {
      if (!active || !store.get().isPending) return
      const isRefetching = current !== undefined
      store.set({ ...settledState(session), isRefetching })
    },
    dispose() {
      tabs.close()
      doc?.removeEventListener('visibilitychange', onVisible)
    },
  }
}
