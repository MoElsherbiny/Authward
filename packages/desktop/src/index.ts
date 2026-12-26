/**
 * @authward/desktop: Electron and Tauri. Social sign-in opens the user's own browser and
 * comes back through a loopback link or a deep link with PKCE; the session token stays in the
 * operating system's keychain and is sent as a bearer token.
 * @packageDocumentation
 */
import type { AuthClient, ClientResult } from '@authward/client'
import { createExpoClient, type ExpoClientOptions, webCrypto } from '@authward/expo'
import type { CallbackReceiver } from './receiver'
import {
  linkWithSystemBrowser,
  type SystemBrowserDeps,
  signInSsoWithSystemBrowser,
  signInWithSystemBrowser,
} from './sign-in'

export type { TokenStore } from '@authward/expo'
export { memoryTokens } from '@authward/expo'
export type { CallbackReceiver, PendingCallback } from './receiver'
export {
  linkWithSystemBrowser,
  type SystemBrowserDeps,
  signInSsoWithSystemBrowser,
  signInWithSystemBrowser,
} from './sign-in'

/** Settings for {@link createDesktopClient}. */
export interface DesktopClientOptions
  extends Omit<ExpoClientOptions, 'callbackURL' | 'browser' | 'appState' | 'passkey'> {
  /** How the browser comes back: `loopbackReceiver()` in Electron, a Tauri receiver in Tauri. */
  readonly receiver?: CallbackReceiver
  /** Opens the system browser: Electron's `shell.openExternal`, Tauri's `openUrl`. */
  readonly openExternal?: (url: string) => unknown
}

/** The members `createDesktopClient` adds under `desktop`. */
export interface DesktopExtras {
  /** Social sign-in in the system browser. Needs `receiver` and `openExternal`. */
  signInSocial<T = unknown>(provider: string): Promise<ClientResult<T>>
  /** Sign-in through the SSO connection of a work email. Needs `receiver` and `openExternal`. */
  signInSso<T = unknown>(email: string): Promise<ClientResult<T>>
  /** Links a provider to the signed-in user. Needs `receiver` and `openExternal`. */
  linkSocial(provider: string): Promise<ClientResult<{ status: boolean }>>
  /** True when a token is stored, without a network call. */
  hasToken(): Promise<boolean>
  /** Stops watching the session. */
  dispose(): void
}

/** A typed client with the desktop helpers under `desktop`. */
export type DesktopAuthClient<A> = AuthClient<A> & { readonly desktop: DesktopExtras }

const failed = (code: string, message: string): ClientResult<never> => ({
  data: null,
  error: { status: 0, code, message },
})

/**
 * Creates the auth client for an Electron main process or a Tauri webview.
 * @example
 * const authClient = createDesktopClient<typeof auth>({
 *   baseURL: 'https://api.example.com',
 *   tokens: safeStorageTokens(safeStorage, { file: join(app.getPath('userData'), 'session') }),
 *   receiver: loopbackReceiver(),
 *   openExternal: shell.openExternal,
 * })
 */
export function createDesktopClient<A = unknown>(
  options: DesktopClientOptions,
): DesktopAuthClient<A> {
  const { receiver, openExternal, ...rest } = options
  const client = createExpoClient<A>(rest)
  const authURL = `${options.baseURL.replace(/\/$/, '')}${options.basePath ?? '/api/auth'}`
  /** Runs a browser flow, unless something it needs is missing or the token couldn't be kept. */
  const inBrowser = async <T>(
    run: (deps: SystemBrowserDeps) => Promise<ClientResult<T>>,
  ): Promise<ClientResult<T>> => {
    if (!receiver || !openExternal)
      return failed('NOT_CONFIGURED', 'Pass receiver and openExternal to createDesktopClient.')
    try {
      await options.tokens.check?.()
    } catch (error) {
      return failed('TOKEN_STORAGE_FAILED', error instanceof Error ? error.message : String(error))
    }
    return run({
      authURL,
      receiver,
      openExternal,
      crypto: options.crypto ?? webCrypto(),
      $fetch: client.$fetch,
      refetch: () => client.$session.notifyChange(),
    })
  }
  const desktop: DesktopExtras = {
    signInSocial: (provider) => inBrowser((deps) => signInWithSystemBrowser(deps, provider)),
    signInSso: (email) => inBrowser((deps) => signInSsoWithSystemBrowser(deps, email)),
    linkSocial: (provider) => inBrowser((deps) => linkWithSystemBrowser(deps, provider)),
    hasToken: () => client.expo.hasToken(),
    dispose: () => client.expo.dispose(),
  }
  return new Proxy(client, {
    get: (target, key, receiver) =>
      key === 'desktop' ? desktop : key === 'expo' ? undefined : Reflect.get(target, key, receiver),
  }) as unknown as DesktopAuthClient<A>
}
