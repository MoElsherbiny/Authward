import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { oidcProfile } from './shared'

/** Options for {@link asana}. */
export interface AsanaOptions extends ProviderOptions {}

const API = 'https://app.asana.com/api/1.0'

/**
 * Sign in with Asana, through OpenID Connect. The email is verified when the
 * `email_verified` claim is true. Asana's docs don't mention a nonce, so none is sent; state
 * and PKCE bind the callback to the browser.
 * @see https://developers.asana.com/docs/openid-connect
 */
export function asana(options: AsanaOptions): OAuthProvider {
  const userInfo = `${API}/openid_connect/userinfo`
  return {
    ...options,
    id: 'asana',
    name: 'Asana',
    oidc: true,
    nonce: false,
    defaultScopes: ['openid', 'email', 'profile'],
    endpoints: {
      authorization: 'https://app.asana.com/-/oauth_authorize',
      token: 'https://app.asana.com/-/oauth_token',
      revocation: 'https://app.asana.com/-/oauth_revoke',
      userInfo,
      jwks: `${API}/openid_connect/jwks`,
      issuer: API,
    },
    getProfile: (input) => oidcProfile(input, userInfo),
  }
}
