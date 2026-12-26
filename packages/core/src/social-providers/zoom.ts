import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text } from './shared'

/** Options for {@link zoom}. */
export interface ZoomOptions extends ProviderOptions {}

const ME = 'https://api.zoom.us/v2/users/me'

/**
 * Sign in with Zoom. Scopes are set on your Zoom app, not in the request: give it
 * `user:read:user`. Zoom's `verified` field is about the account, not clearly about the email,
 * so the email counts as unverified.
 * @see https://developers.zoom.us/docs/integrations/oauth/
 */
export function zoom(options: ZoomOptions): OAuthProvider {
  return {
    ...options,
    id: 'zoom',
    name: 'Zoom',
    tokenAuth: 'basic',
    defaultScopes: [],
    endpoints: {
      authorization: 'https://zoom.us/oauth/authorize',
      token: 'https://zoom.us/oauth/token',
      revocation: 'https://zoom.us/oauth/revoke',
      userInfo: ME,
    },
    getProfile: async (input) => {
      const user = record(await input.getJson(ME))
      return {
        id: text(user.id) ?? '',
        email: text(user.email),
        emailVerified: false,
        name: text(user.display_name),
        image: text(user.pic_url),
        raw: user,
      }
    },
  }
}
