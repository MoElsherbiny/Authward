import { type AppStateModule, watchForeground } from './lifecycle'

/** The parts of `expo-local-authentication` used here. */
export interface LocalAuthModule {
  hasHardwareAsync(): Promise<boolean>
  isEnrolledAsync(): Promise<boolean>
  authenticateAsync(options?: {
    readonly promptMessage?: string
    readonly disableDeviceFallback?: boolean
    readonly cancelLabel?: string
  }): Promise<{ readonly success: boolean; readonly error?: string }>
}

/** Settings for {@link createBiometricLock}. */
export interface BiometricLockOptions {
  /** The `expo-local-authentication` module. */
  readonly localAuth: LocalAuthModule
  /** Locks again after the app was in the background this many seconds. Default 300. */
  readonly lockAfter?: number
  /** Allow the device passcode when biometrics fail. Default `true`. */
  readonly allowPasscode?: boolean
  /** React Native's `AppState`, to lock again after time in the background. */
  readonly appState?: AppStateModule
  /** The clock, for tests. Default `Date.now`. */
  readonly now?: () => number
}

/** A Face ID, Touch ID or fingerprint gate in front of the signed-in app. */
export interface BiometricLock {
  /** True while the app should show its lock screen. Starts locked. */
  isLocked(): boolean
  /** Shows the system prompt. Resolves `true` when it unlocked. */
  unlock(promptMessage?: string): Promise<boolean>
  /** Locks now, for example on sign-out. */
  lock(): void
  /** Called with the new state each time it locks or unlocks. Returns the unsubscribe. */
  subscribe(listener: (locked: boolean) => void): () => void
  /** Stops watching the app state. */
  dispose(): void
}

/**
 * A biometric lock for the app's UI. It starts locked, unlocks after the system prompt and
 * locks again when the app was in the background longer than `lockAfter`. When biometrics
 * fail or none are enrolled, the device passcode is asked instead, unless `allowPasscode` is
 * `false`, which keeps it locked. The session token itself is unaffected: to also guard it on
 * disk, use `secureStoreTokens(SecureStore, { requireAuthentication: true })`.
 */
export function createBiometricLock(options: BiometricLockOptions): BiometricLock {
  const lockAfter = (options.lockAfter ?? 300) * 1000
  const now = options.now ?? (() => Date.now())
  const listeners = new Set<(locked: boolean) => void>()
  let locked = true
  let leftAt: number | null = null
  const setLocked = (next: boolean): void => {
    if (next === locked) return
    locked = next
    for (const listener of listeners) listener(locked)
  }
  const stop = options.appState
    ? watchForeground(options.appState, {
        onBackground: () => {
          leftAt = now()
        },
        onActive: () => {
          if (leftAt !== null && now() - leftAt >= lockAfter) setLocked(true)
          leftAt = null
        },
      })
    : () => undefined
  return {
    isLocked: () => locked,
    async unlock(promptMessage = 'Unlock') {
      const { localAuth } = options
      const ready = (await localAuth.hasHardwareAsync()) && (await localAuth.isEnrolledAsync())
      if (!ready && options.allowPasscode === false) return false
      const result = await localAuth.authenticateAsync({
        promptMessage,
        disableDeviceFallback: options.allowPasscode === false,
      })
      if (result.success) setLocked(false)
      return result.success
    },
    lock: () => setLocked(true),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispose: stop,
  }
}
