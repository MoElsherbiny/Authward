import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text } from './shared'

/** Options for {@link spotify}. */
export interface SpotifyOptions extends ProviderOptions {}

const ME = 'https://api.spotify.com/v1/me'

/**
 * Sign in with Spotify. Spotify took the email out of its profile in February 2026, so new
 * users get `EMAIL_NOT_FOUND`; signed-in users can link it. Should an app still get an email,
 * it counts as unverified. The id is `account_id`, which Spotify says to use for linking.
 * @see https://developer.spotify.com/documentation/web-api/reference/get-current-users-profile
 */
export function spotify(options: SpotifyOptions): OAuthProvider {
  return {
    ...options,
    id: 'spotify',
    name: 'Spotify',
    tokenAuth: 'basic',
    defaultScopes: ['user-read-email'],
    endpoints: {
      authorization: 'https://accounts.spotify.com/authorize',
      token: 'https://accounts.spotify.com/api/token',
      userInfo: ME,
    },
    getProfile: async (input) => {
      const user = record(await input.getJson(ME))
      const images = Array.isArray(user.images) ? user.images : []
      return {
        id: text(user.account_id) ?? '',
        email: text(user.email),
        emailVerified: false,
        name: text(user.display_name),
        image: text(record(images[0]).url),
        raw: user,
      }
    },
  }
}
