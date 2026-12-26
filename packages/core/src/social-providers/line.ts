import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { endsAccessToken } from './revocation'
import { profileFromClaims, record } from './shared'

/** Options for {@link line}. */
export interface LineOptions extends ProviderOptions {}

const API = 'https://api.line.me/oauth2/v2.1'

/**
 * Sign in with LINE. LINE signs web ID tokens with the channel secret, so Authward asks LINE's
 * verify endpoint to check the token and read the profile. The email needs LINE's approval
 * for your channel, and LINE doesn't say it was checked, so it counts as unverified.
 * @see https://developers.line.biz/en/docs/line-login/verify-id-token/
 */
export function line(options: LineOptions): OAuthProvider {
  const provider: OAuthProvider = {
    ...options,
    id: 'line',
    name: 'LINE',
    defaultScopes: ['openid', 'profile', 'email'],
    endpoints: {
      authorization: 'https://access.line.me/oauth2/v2.1/authorize',
      token: `${API}/token`,
      userInfo: `${API}/userinfo`,
    },
    getProfile: async ({ tokens, getJson }) => {
      const { idToken } = tokens
      const claims = idToken
        ? await getJson(`${API}/verify`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ id_token: idToken, client_id: options.clientId }),
          })
        : await getJson(`${API}/userinfo`)
      return { ...profileFromClaims(record(claims)), emailVerified: false }
    },
  }
  return endsAccessToken(provider, (token) => ({
    url: `${API}/revoke`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        access_token: token,
        client_id: options.clientId,
        client_secret: options.clientSecret ?? '',
      }),
    },
  }))
}
