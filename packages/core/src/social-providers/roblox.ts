import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { oidcProfile } from './shared'

/** Options for {@link roblox}. */
export interface RobloxOptions extends ProviderOptions {}

const BASE = 'https://apis.roblox.com/oauth'

/**
 * Sign in with Roblox, through OpenID Connect. Roblox keeps some scopes for its own apps and
 * doesn't say which, so `email` is not asked for: new users get `EMAIL_NOT_FOUND`, and
 * signed-in users can link it. If your app may use `email`, add it to `scopes`; the email is
 * then verified when the `email_verified` claim is true.
 * @see https://create.roblox.com/docs/cloud/auth/oauth2-reference
 */
export function roblox(options: RobloxOptions): OAuthProvider {
  const userInfo = `${BASE}/v1/userinfo`
  return {
    ...options,
    id: 'roblox',
    name: 'Roblox',
    oidc: true,
    defaultScopes: ['openid', 'profile'],
    endpoints: {
      authorization: `${BASE}/v1/authorize`,
      token: `${BASE}/v1/token`,
      revocation: `${BASE}/v1/token/revoke`,
      userInfo,
      jwks: `${BASE}/v1/certs`,
      issuer: `${BASE}/`,
    },
    getProfile: (input) => oidcProfile(input, userInfo),
  }
}
