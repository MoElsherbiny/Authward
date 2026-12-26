import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { userInfoEmailProfile } from './shared'

/** Options for {@link huggingface}. */
export interface HuggingFaceOptions extends ProviderOptions {}

/**
 * Sign in with Hugging Face, through OpenID Connect. The email is verified when userinfo's
 * `email_verified` is true. The docs don't mention a nonce, so none is sent; state and PKCE
 * bind the callback to the browser.
 * @see https://huggingface.co/docs/hub/oauth
 */
export function huggingface(options: HuggingFaceOptions): OAuthProvider {
  const issuer = 'https://huggingface.co'
  const userInfo = `${issuer}/oauth/userinfo`
  return {
    ...options,
    id: 'huggingface',
    name: 'Hugging Face',
    oidc: true,
    nonce: false,
    defaultScopes: ['openid', 'profile', 'email'],
    endpoints: {
      authorization: `${issuer}/oauth/authorize`,
      token: `${issuer}/oauth/token`,
      revocation: `${issuer}/oauth/revoke`,
      userInfo,
      jwks: `${issuer}/oauth/jwks`,
      issuer,
    },
    getProfile: (input) => userInfoEmailProfile(input, userInfo),
  }
}
