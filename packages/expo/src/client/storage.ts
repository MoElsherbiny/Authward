/** Where the app keeps its session token. */
export interface TokenStore {
  get(): Promise<string | null>
  set(token: string): Promise<void>
  clear(): Promise<void>
  /**
   * Reads what must survive an app restart besides the token: a trusted device, or the proof
   * for a sign-in link that is still in the user's inbox. Without this pair it is kept in
   * memory only.
   */
  getState?(): Promise<string | null>
  /** Saves that state, or removes it with `null`. */
  setState?(state: string | null): Promise<void>
  /**
   * Throws when a token could not be saved here, with a message that says how to fix it. It
   * is asked before a sign-in, so no session is made that the app can't keep.
   */
  check?(): void | Promise<void>
}

/** Options `expo-secure-store` takes on each call. */
export interface SecureStoreCallOptions {
  /** When the keychain item can be read, as an `expo-secure-store` constant. */
  readonly keychainAccessible?: number
  /** Asks for biometrics or the passcode before each read. */
  readonly requireAuthentication?: boolean
  /** The text shown when the device asks to unlock the item. */
  readonly authenticationPrompt?: string
}

/** The parts of `expo-secure-store` used here: pass `import * as SecureStore`. */
export interface SecureStoreModule {
  getItemAsync(key: string, options?: SecureStoreCallOptions): Promise<string | null>
  setItemAsync(key: string, value: string, options?: SecureStoreCallOptions): Promise<void>
  deleteItemAsync(key: string, options?: SecureStoreCallOptions): Promise<void>
  readonly WHEN_UNLOCKED_THIS_DEVICE_ONLY?: number
}

/** Settings for {@link secureStoreTokens}. */
export interface SecureStoreTokenOptions {
  /** The storage key. Letters, digits, `.`, `-` and `_`. Default `authward.session_token`. */
  readonly key?: string
  /** Ask for Face ID, Touch ID or the fingerprint each time the token is read from disk. */
  readonly requireAuthentication?: boolean
  /** The text shown when the device asks to unlock the token. */
  readonly authenticationPrompt?: string
}

/**
 * Keeps the token in the iOS Keychain or the Android Keystore through `expo-secure-store`.
 * It is readable only while the device is unlocked, stays on this device (no iCloud or
 * backup restore), and is cached in memory after the first read.
 * @example
 * import * as SecureStore from 'expo-secure-store'
 * const tokens = secureStoreTokens(SecureStore)
 */
export function secureStoreTokens(
  store: SecureStoreModule,
  options: SecureStoreTokenOptions = {},
): TokenStore {
  const key = options.key ?? 'authward.session_token'
  if (!/^[\w.-]{1,128}$/.test(key)) throw new Error('secureStoreTokens: invalid key')
  const callOptions: SecureStoreCallOptions = {
    ...(store.WHEN_UNLOCKED_THIS_DEVICE_ONLY === undefined
      ? {}
      : { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
    ...(options.requireAuthentication ? { requireAuthentication: true } : {}),
    ...(options.authenticationPrompt ? { authenticationPrompt: options.authenticationPrompt } : {}),
  }
  // The state is read during a sign-in, which must not ask for Face ID.
  const { requireAuthentication: _, authenticationPrompt: __, ...stateOptions } = callOptions
  let cached: string | null | undefined
  return {
    async get() {
      if (cached === undefined) cached = await store.getItemAsync(key, callOptions)
      return cached
    },
    async set(token) {
      await store.setItemAsync(key, token, callOptions)
      cached = token
    },
    async clear() {
      cached = null
      await store.deleteItemAsync(key, callOptions)
    },
    getState: () => store.getItemAsync(`${key}.state`, stateOptions),
    setState: (state) =>
      state === null
        ? store.deleteItemAsync(`${key}.state`, stateOptions)
        : store.setItemAsync(`${key}.state`, state, stateOptions),
  }
}

/** A token store in memory only, for tests and for web builds of the app. */
export function memoryTokens(initial: string | null = null): TokenStore {
  let token = initial
  return {
    get: async () => token,
    set: async (next) => {
      token = next
    },
    clear: async () => {
      token = null
    },
  }
}
