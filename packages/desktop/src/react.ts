/**
 * The desktop client with a React hook: `createDesktopClient` as in `@authward/desktop`, plus
 * `useSession()`. For a Tauri webview, or an Electron renderer that holds the client.
 * @module
 */
'use client'

import type { SessionOf, SessionState } from '@authward/client'
import { useSessionStore } from '@authward/client/react'
import {
  createDesktopClient as createBase,
  type DesktopAuthClient,
  type DesktopClientOptions,
} from './index'

/** The desktop client with the session hook. */
export type DesktopReactClient<A> = DesktopAuthClient<A> & {
  /** The current session. Re-renders when it changes. `initial` shows on the first render. */
  readonly useSession: (initial?: SessionOf<A> | null) => SessionState<SessionOf<A>>
}

/** Creates the auth client for a desktop app built with React, with `useSession()`. */
export function createDesktopClient<A = unknown>(
  options: DesktopClientOptions,
): DesktopReactClient<A> {
  const client = createBase<A>(options)
  // biome-ignore lint/correctness/noComponentHookFactories: one hook per client, like a module-level hook
  const useSession = (initial?: SessionOf<A> | null): SessionState<SessionOf<A>> =>
    useSessionStore(client.$session, initial)
  return new Proxy(client, {
    get: (target, key, receiver) =>
      key === 'useSession' ? useSession : Reflect.get(target, key, receiver),
  }) as DesktopReactClient<A>
}
