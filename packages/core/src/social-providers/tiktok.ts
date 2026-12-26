import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { endsAccessToken } from './revocation'
import { record, text } from './shared'

/** Options for {@link tiktok}. `clientId` is the client key. */
export interface TikTokOptions extends ProviderOptions {}

const API = 'https://open.tiktokapis.com/v2'
const FIELDS = 'open_id,union_id,avatar_url,display_name'

/**
 * Sign in with TikTok. TikTok never shares an email, so new users get `EMAIL_NOT_FOUND`;
 * signed-in users can link it. PKCE is off: TikTok documents it for mobile and desktop apps
 * only, with a hex challenge that standard S256 would not match. State and the client secret
 * protect the sign-in.
 * @see https://developers.tiktok.com/doc/login-kit-web/
 * @see https://developers.tiktok.com/doc/login-kit-desktop/
 */
export function tiktok(options: TikTokOptions): OAuthProvider {
  const userInfo = `${API}/user/info/?fields=${FIELDS}`
  const provider: OAuthProvider = {
    ...options,
    id: 'tiktok',
    name: 'TikTok',
    pkce: options.pkce ?? false,
    clientIdParam: 'client_key',
    scopeSeparator: ',',
    defaultScopes: ['user.info.basic'],
    endpoints: {
      authorization: 'https://www.tiktok.com/v2/auth/authorize/',
      token: `${API}/oauth/token/`,
      userInfo,
    },
    getProfile: async (input) => {
      const user = record(record(record(await input.getJson(userInfo)).data).user)
      return {
        id: text(user.open_id) ?? '',
        email: undefined,
        emailVerified: false,
        name: text(user.display_name),
        image: text(user.avatar_url),
        raw: user,
      }
    },
  }
  return endsAccessToken(provider, (token) => ({
    url: `${API}/oauth/revoke/`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: options.clientId,
        client_secret: options.clientSecret ?? '',
        token,
      }),
    },
  }))
}
