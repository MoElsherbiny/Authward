import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { type AppleKey, appleClientSecret } from './apple-secret'
import { profileFromClaims } from './shared'

/**
 * Options for {@link apple}. `clientId` is the Services ID. Pass `key` to have
 * Authward sign a fresh client secret, or a ready `clientSecret`.
 */
export interface AppleOptions extends ProviderOptions {
  /**
   * Your Sign in with Apple key: team id, key id and the private key, to sign a fresh client
   * secret.
   */
  readonly key?: AppleKey
}

/**
 * Sign in with Apple. Apple posts the callback as a form and sends the user's name only
 * on the first sign-in; Authward reads both. Add your app's bundle id to `audience`
 * to accept ID tokens from native sign-in.
 */
export function apple(options: AppleOptions): OAuthProvider {
  const { key, ...rest } = options
  return {
    ...rest,
    id: 'apple',
    name: 'Apple',
    oidc: true,
    responseMode: 'form_post',
    defaultScopes: ['name', 'email'],
    endpoints: {
      authorization: 'https://appleid.apple.com/auth/authorize',
      token: 'https://appleid.apple.com/auth/token',
      revocation: 'https://appleid.apple.com/auth/revoke',
      jwks: 'https://appleid.apple.com/auth/keys',
      issuer: 'https://appleid.apple.com',
    },
    ...(key ? { getClientSecret: () => appleClientSecret(key, options.clientId, Date.now()) } : {}),
    getProfile: async (input) => profileFromClaims(input.claims ?? {}),
  }
}
