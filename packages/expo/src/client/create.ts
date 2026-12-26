import {
  type AuthClient,
  type AuthClientOptions,
  type ClientResult,
  createAuthClient,
} from '@authward/client'
import { bearerFetch, STORAGE_FAILED, storageProblem } from './bearer-fetch'
import { type AppStateModule, watchForeground } from './lifecycle'
import {
  type AppLinkDeps,
  finishAppLink,
  type MagicLinkInput,
  sendAppMagicLink,
} from './magic-link'
import {
  addNativePasskey,
  type NativePasskeyModule,
  type NativePasskeyUse,
  signInWithNativePasskey,
} from './passkey'
import { type PkceCrypto, webCrypto } from './pkce'
import {
  type AuthSessionBrowser,
  type BrowserSignInDeps,
  failed,
  linkWithBrowser,
  signInWithBrowser,
  signInWithSso,
} from './social'
import { createClientState } from './state'
import type { TokenStore } from './storage'

/** Settings for {@link createExpoClient}. */
export interface ExpoClientOptions
  extends Omit<
    AuthClientOptions,
    'baseURL' | 'fetch' | 'redirect' | 'refetchOnFocus' | 'loadOnServer'
  > {
  /** The auth server's origin, such as `https://api.example.com`. Must be absolute. */
  readonly baseURL: string
  /** Where the token lives: `secureStoreTokens(SecureStore)` in an app. */
  readonly tokens: TokenStore
  /**
   * The app link the browser sign-in returns to: a universal link such as
   * `https://example.com/auth/callback`, or a custom scheme such as `myapp://auth/callback`.
   */
  readonly callbackURL?: string
  /** `expo-web-browser`, for social sign-in. */
  readonly browser?: AuthSessionBrowser
  /** For the PKCE pair. Default: `globalThis.crypto`. Pass `expoCrypto(Crypto)` in Expo Go. */
  readonly crypto?: PkceCrypto
  /** React Native's `AppState`: the session is refetched when the app comes to the foreground. */
  readonly appState?: AppStateModule
  /** A native passkey module, such as `react-native-passkey`. */
  readonly passkey?: NativePasskeyModule
  /** The fetch to use. Default the global `fetch`. */
  readonly fetch?: typeof fetch
}

/** The members `createExpoClient` adds under `expo`. */
export interface ExpoExtras {
  /** Social sign-in in the system browser with PKCE. Needs `browser` and `callbackURL`. */
  signInSocial<T = unknown>(provider: string): Promise<ClientResult<T>>
  /** Sign-in through the SSO connection of a work email. Needs `browser` and `callbackURL`. */
  signInSso<T = unknown>(email: string): Promise<ClientResult<T>>
  /** Links a provider to the signed-in user. Needs `browser` and `callbackURL`. */
  linkSocial(provider: string): Promise<ClientResult<{ status: boolean }>>
  /** Emails a sign-in link that opens the app. Needs `callbackURL` and the `magicLink` plugin. */
  signInMagicLink(input: MagicLinkInput): Promise<ClientResult<{ status: boolean }>>
  /**
   * Finishes a sign-in from the link that opened the app. Give it every link, such as from
   * `Linking.useLinkingURL()`: it resolves `null` for the ones that are not its own.
   */
  handleLink<T = unknown>(url: string): Promise<ClientResult<T> | null>
  /** Adds a passkey to the signed-in user. Needs `passkey`. */
  addPasskey<T = unknown>(name?: string): Promise<ClientResult<T>>
  /** Signs in, or passes a second step with `use`, with a passkey. Needs `passkey`. */
  signInWithPasskey<T = unknown>(options?: {
    readonly use?: NativePasskeyUse | undefined
  }): Promise<ClientResult<T>>
  /** True when a token is stored, without a network call. */
  hasToken(): Promise<boolean>
  /** Stops watching the app state. */
  dispose(): void
}

/** A typed client with the Expo helpers under `expo`. */
export type ExpoAuthClient<A> = AuthClient<A> & { readonly expo: ExpoExtras }

const missing = (what: string): ClientResult<never> =>
  failed('NOT_CONFIGURED', `Pass ${what} to createExpoClient.`)

/**
 * Creates the auth client for React Native and Expo. The session token is kept in secure
 * storage and sent as a bearer token. The device's cookie jar is not used at all.
 * @example
 * const authClient = createExpoClient<typeof auth>({
 *   baseURL: 'https://api.example.com',
 *   tokens: secureStoreTokens(SecureStore),
 *   callbackURL: 'myapp://auth/callback',
 *   browser: WebBrowser,
 *   appState: AppState,
 * })
 */
export function createExpoClient<A = unknown>(options: ExpoClientOptions): ExpoAuthClient<A> {
  const { tokens, callbackURL, browser, appState, passkey, ...rest } = options
  const state = createClientState(tokens)
  const fetch = bearerFetch({
    origin: options.baseURL,
    basePath: options.basePath,
    tokens,
    state,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  })
  const client = createAuthClient<A>({
    ...rest,
    fetch,
    refetchOnFocus: false,
    // There is no page in React Native, and the client serves one person.
    loadOnServer: true,
  })
  // After a sign-in, a request that is already running would bring the signed-out answer.
  const refetch = (): Promise<void> => client.$session.notifyChange()
  const stop = appState
    ? watchForeground(appState, { onActive: () => void client.$session.refetch() })
    : () => {}
  const authURL = `${options.baseURL.replace(/\/$/, '')}${options.basePath ?? '/api/auth'}`
  const deps = { $fetch: client.$fetch, refetch }
  const crypto = options.crypto ?? webCrypto()
  /** Runs a browser flow, unless something it needs is missing or the token couldn't be kept. */
  const inBrowser = async <T>(
    run: (deps: BrowserSignInDeps) => Promise<ClientResult<T>>,
  ): Promise<ClientResult<T>> => {
    if (!browser || !callbackURL) return missing('browser and callbackURL')
    const problem = await storageProblem(tokens)
    if (problem) return failed(STORAGE_FAILED, problem)
    return run({ ...deps, authURL, callbackURL, browser, crypto })
  }
  const links: AppLinkDeps | null = callbackURL ? { ...deps, callbackURL, crypto, state } : null
  const expo: ExpoExtras = {
    signInSocial: (provider) => inBrowser((flow) => signInWithBrowser(flow, provider)),
    signInSso: (email) => inBrowser((flow) => signInWithSso(flow, email)),
    linkSocial: (provider) => inBrowser((flow) => linkWithBrowser(flow, provider)),
    signInMagicLink: async (input) =>
      links ? sendAppMagicLink(links, input) : missing('callbackURL'),
    handleLink: async (url) => (links ? finishAppLink(links, url) : null),
    addPasskey: async (name) =>
      passkey ? addNativePasskey({ ...deps, passkey }, name) : missing('passkey'),
    signInWithPasskey: async (options) =>
      passkey ? signInWithNativePasskey({ ...deps, passkey }, options?.use) : missing('passkey'),
    hasToken: async () => (await tokens.get()) !== null,
    dispose: () => {
      stop()
      client.$session.dispose()
    },
  }
  return new Proxy(client, {
    get: (target, key, receiver) => (key === 'expo' ? expo : Reflect.get(target, key, receiver)),
  }) as ExpoAuthClient<A>
}
