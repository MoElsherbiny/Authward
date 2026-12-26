import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { endsAccessToken } from './revocation'
import { oidcProfile, text, withParams } from './shared'

/** Options for {@link twitch}. */
export interface TwitchOptions extends ProviderOptions {
  /** `true` makes the user approve again on every sign-in. */
  readonly forceVerify?: boolean
}

const BASE = 'https://id.twitch.tv/oauth2'
const WANTED = { email: null, email_verified: null, picture: null, preferred_username: null }

/**
 * Sign in with Twitch, through OpenID Connect. The email is verified when the
 * `email_verified` claim is true.
 * @see https://dev.twitch.tv/docs/authentication/getting-tokens-oidc/
 */
export function twitch(options: TwitchOptions): OAuthProvider {
  const userInfo = `${BASE}/userinfo`
  const provider: OAuthProvider = {
    ...options,
    id: 'twitch',
    name: 'Twitch',
    oidc: true,
    defaultScopes: ['openid', 'user:read:email'],
    endpoints: {
      authorization: `${BASE}/authorize`,
      token: `${BASE}/token`,
      userInfo,
      jwks: `${BASE}/keys`,
      issuer: BASE,
    },
    // Twitch leaves these claims out unless they are asked for by name.
    authorizationParams: withParams(options, {
      claims: JSON.stringify({ id_token: WANTED, userinfo: WANTED }),
      force_verify: options.forceVerify ? 'true' : undefined,
    }),
    getProfile: async (input) => {
      const profile = await oidcProfile(input, userInfo)
      return { ...profile, name: text(profile.raw.preferred_username) ?? profile.name }
    },
  }
  return endsAccessToken(provider, (token) => ({
    url: `${BASE}/revoke`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: options.clientId, token }),
    },
  }))
}
