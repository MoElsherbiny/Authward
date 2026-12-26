/**
 * Browser helpers for passkeys: `passkeyClient()` for `createAuthClient`, plus helpers that run
 * the browser prompt, such as {@link addPasskey}, {@link signInWithPasskey} and
 * {@link signUpWithPasskey}, or keep password managers up to date.
 * @module
 */
export { browserSupportsWebAuthn, browserSupportsWebAuthnAutofill } from '@simplewebauthn/browser'
export { addPasskey, signUpWithPasskey } from './browser/register'
export {
  type PasskeyUse,
  type SignInWithPasskeyOptions,
  signInWithPasskey,
} from './browser/sign-in'
export { removePasskey, syncPasskeys } from './browser/signals'
export type { PasskeyAuthClient, PasskeyClientError, PasskeyResult } from './browser/types'

/** The shape `@authward/client` accepts as a plugin. */
export interface PasskeyClientPlugin {
  readonly id: string
  readonly pathMethods: Readonly<Record<string, 'GET' | 'POST'>>
  readonly sessionRoutes: readonly string[]
}

/** For `passkey`: the read routes, the bodiless posts, and the routes that start a session. */
export function passkeyClient(): PasskeyClientPlugin {
  return {
    id: 'passkey',
    pathMethods: {
      '/passkey/generate-register-options': 'GET',
      '/passkey/generate-authenticate-options': 'GET',
      '/passkey/list-user-passkeys': 'GET',
      '/passkey/signal-data': 'GET',
      '/passkey/related-origins': 'GET',
      '/passkey/two-factor-options': 'POST',
      '/passkey/step-up-options': 'POST',
    },
    sessionRoutes: ['/sign-in/passkey', '/sign-up/passkey', '/passkey/verify-two-factor'],
  }
}
