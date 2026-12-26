import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { oidcProfile } from './shared'

/** Options for {@link linkedin}. */
export interface LinkedInOptions extends ProviderOptions {}

/**
 * Sign in with LinkedIn, through OpenID Connect. LinkedIn returns no nonce, so
 * none is sent; state and PKCE bind the callback to the browser.
 *
 * LinkedIn documents PKCE only for its native endpoint, so this default is not confirmed
 * against a live app. If the token exchange fails, set `pkce: false`. Then `state` and the
 * client secret are the protection.
 * @see https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow-native
 */
export function linkedin(options: LinkedInOptions): OAuthProvider {
  const userInfo = 'https://api.linkedin.com/v2/userinfo'
  return {
    ...options,
    id: 'linkedin',
    name: 'LinkedIn',
    oidc: true,
    nonce: false,
    defaultScopes: ['openid', 'profile', 'email'],
    endpoints: {
      authorization: 'https://www.linkedin.com/oauth/v2/authorization',
      token: 'https://www.linkedin.com/oauth/v2/accessToken',
      userInfo,
      jwks: 'https://www.linkedin.com/oauth/openid/jwks',
      // The docs show the first, the live discovery document the second.
      issuer: (iss) =>
        iss === 'https://www.linkedin.com' || iss === 'https://www.linkedin.com/oauth',
    },
    getProfile: (input) => oidcProfile(input, userInfo),
  }
}
