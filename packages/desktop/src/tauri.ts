/**
 * Tauri helpers: receivers for a deep link (`@tauri-apps/plugin-deep-link`) or a loopback
 * port (`tauri-plugin-oauth`), and a token store in Stronghold's encrypted vault.
 * @module
 */
import type { TokenStore } from '@authward/expo'
import { type CallbackReceiver, onceWithTimeout, randomNonce, sameLink } from './receiver'

export type { CallbackReceiver, PendingCallback } from './receiver'

type Unlisten = () => void

/** Settings for {@link deepLinkReceiver}. */
export interface DeepLinkOptions {
  /** The app's registered link, such as `myapp://auth/callback`. */
  readonly callbackURL: string
  /** `onOpenUrl` from `@tauri-apps/plugin-deep-link`. */
  readonly onOpenUrl: (handler: (urls: string[]) => void) => Promise<Unlisten>
  /** Seconds to wait for the browser. Default 300. */
  readonly timeout?: number
}

/**
 * Waits for the app's deep link. Links to any other path are ignored. On Windows and Linux,
 * add the single-instance plugin so the link reaches the running app.
 */
export function deepLinkReceiver(options: DeepLinkOptions): CallbackReceiver {
  return {
    start: async () => {
      const done = onceWithTimeout(options.timeout ?? 300)
      const unlisten = await options.onOpenUrl((urls) => {
        const match = urls.find((url) => sameLink(url, options.callbackURL))
        if (match) done.settle(match)
      })
      void done.promise.then(unlisten)
      return {
        callbackURL: options.callbackURL,
        wait: () => done.promise,
        close: () => done.settle(null),
      }
    },
  }
}

/** The parts of `tauri-plugin-oauth`'s JavaScript API used here. */
export interface OAuthPluginModule {
  start(config?: { response?: string }): Promise<number>
  cancel(port: number): Promise<void>
  onUrl(handler: (url: string) => void): Promise<Unlisten>
}

/**
 * Waits on a random loopback port opened by `tauri-plugin-oauth`. The link carries 128 random
 * bits in its path, and anything else that reaches the port is ignored. Needs `loopback: true`
 * on the server's `expo()` plugin.
 */
export function oauthPluginReceiver(
  plugin: OAuthPluginModule,
  options: { readonly timeout?: number; readonly response?: string } = {},
): CallbackReceiver {
  return {
    start: async () => {
      const port = await plugin.start({
        response: options.response ?? 'You are signed in. You can close this tab.',
      })
      const callbackURL = `http://127.0.0.1:${port}/auth/callback/${randomNonce()}`
      const done = onceWithTimeout(options.timeout ?? 300)
      const unlisten = await plugin.onUrl((url) => {
        if (sameLink(url, callbackURL)) done.settle(url)
      })
      void done.promise.then(() => {
        unlisten()
        void plugin.cancel(port).catch(() => {})
      })
      return { callbackURL, wait: () => done.promise, close: () => done.settle(null) }
    },
  }
}

/** The parts of a Stronghold `Store` used here. */
export interface StrongholdStore {
  get(key: string): Promise<Uint8Array | null>
  insert(key: string, value: number[]): Promise<void>
  remove(key: string): Promise<Uint8Array | null>
}

/**
 * Keeps the token in a Stronghold vault, encrypted at rest. `save` writes the vault, usually
 * `() => stronghold.save()`.
 */
export function strongholdTokens(
  store: StrongholdStore,
  options: { readonly save: () => Promise<void>; readonly key?: string },
): TokenStore {
  const key = options.key ?? 'authward.session_token'
  const stateKey = `${key}.state`
  let cache: string | null | undefined
  return {
    async get() {
      if (cache === undefined) {
        const bytes = await store.get(key)
        cache = bytes ? new TextDecoder().decode(bytes) : null
      }
      return cache
    },
    async set(token) {
      await store.insert(key, [...new TextEncoder().encode(token)])
      await options.save()
      cache = token
    },
    async clear() {
      cache = null
      await store.remove(key)
      await options.save()
    },
    async getState() {
      const bytes = await store.get(stateKey)
      return bytes ? new TextDecoder().decode(bytes) : null
    },
    async setState(state) {
      if (state === null) await store.remove(stateKey)
      else await store.insert(stateKey, [...new TextEncoder().encode(state)])
      await options.save()
    },
  }
}
