import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { text, userInfoEmailProfile } from './shared'

/** Options for {@link vercel}. */
export interface VercelOptions extends ProviderOptions {}

const API = 'https://api.vercel.com/login/oauth'

/**
 * Sign in with Vercel, through OpenID Connect. Turn on the `email` and `profile` scopes in
 * your app's settings, or Vercel refuses the request. The email is verified when userinfo's
 * `email_verified` is true. Add the `offline_access` scope for a refresh token.
 * @see https://vercel.com/docs/sign-in-with-vercel/authorization-server-api
 */
export function vercel(options: VercelOptions): OAuthProvider {
  const userInfo = `${API}/userinfo`
  return {
    ...options,
    id: 'vercel',
    name: 'Vercel',
    oidc: true,
    defaultScopes: ['openid', 'email', 'profile'],
    endpoints: {
      authorization: 'https://vercel.com/oauth/authorize',
      token: `${API}/token`,
      revocation: `${API}/token/revoke`,
      userInfo,
      jwks: 'https://vercel.com/.well-known/jwks',
      issuer: 'https://vercel.com',
    },
    getProfile: async (input) => {
      const profile = await userInfoEmailProfile(input, userInfo)
      return { ...profile, name: profile.name ?? text(profile.raw.preferred_username) }
    },
  }
}
