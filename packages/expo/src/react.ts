/**
 * The app client with a React hook: `createExpoClient` as in `@authward/expo`, plus
 * `useSession()`. Import it from here in React Native and Expo apps.
 * @module
 */
'use client'

import type { SessionOf, SessionState } from '@authward/client'
import { useSessionStore } from '@authward/client/react'
import {
  createExpoClient as createBase,
  type ExpoAuthClient,
  type ExpoClientOptions,
} from './client/create'

/** The Expo client with the session hook. */
export type ExpoReactClient<A> = ExpoAuthClient<A> & {
  /** The current session. Re-renders when it changes. `initial` shows on the first render. */
  readonly useSession: (initial?: SessionOf<A> | null) => SessionState<SessionOf<A>>
}

/**
 * Creates the auth client for React Native and Expo, with `useSession()`.
 * @example
 * export const authClient = createExpoClient<typeof auth>({ baseURL, tokens })
 * const { data, isPending } = authClient.useSession()
 */
export function createExpoClient<A = unknown>(options: ExpoClientOptions): ExpoReactClient<A> {
  const client = createBase<A>(options)
  // biome-ignore lint/correctness/noComponentHookFactories: one hook per client, like a module-level hook
  const useSession = (initial?: SessionOf<A> | null): SessionState<SessionOf<A>> =>
    useSessionStore(client.$session, initial)
  return new Proxy(client, {
    get: (target, key, receiver) =>
      key === 'useSession' ? useSession : Reflect.get(target, key, receiver),
  }) as ExpoReactClient<A>
}
