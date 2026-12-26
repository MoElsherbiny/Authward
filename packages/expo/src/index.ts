/**
 * The app side of `@authward/expo`, for React Native and Expo. The server plugin is in
 * `@authward/expo/server`.
 * @module
 */
export { type BearerFetchOptions, bearerFetch } from './client/bearer-fetch'
export {
  type BiometricLock,
  type BiometricLockOptions,
  createBiometricLock,
  type LocalAuthModule,
} from './client/biometric'
export {
  createExpoClient,
  type ExpoAuthClient,
  type ExpoClientOptions,
  type ExpoExtras,
} from './client/create'
export { type AppStateModule, type AppStateStatus, watchForeground } from './client/lifecycle'
export type { MagicLinkInput } from './client/magic-link'
export {
  addNativePasskey,
  type NativePasskeyModule,
  type NativePasskeyUse,
  type PasskeyDeps,
  signInWithNativePasskey,
} from './client/passkey'
export {
  createPkcePair,
  type ExpoCryptoModule,
  expoCrypto,
  type PkceCrypto,
  type PkcePair,
  webCrypto,
} from './client/pkce'
export {
  type AuthSessionBrowser,
  type AuthSessionResult,
  type BrowserSignInDeps,
  linkWithBrowser,
  signInWithBrowser,
  signInWithSso,
} from './client/social'
export type { ClientState } from './client/state'
export {
  memoryTokens,
  type SecureStoreCallOptions,
  type SecureStoreModule,
  type SecureStoreTokenOptions,
  secureStoreTokens,
  type TokenStore,
} from './client/storage'
