import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text } from './shared'

/** Options for {@link x}. */
export interface XOptions extends ProviderOptions {}

const USER = 'https://api.x.com/2/users/me?user.fields=profile_image_url,confirmed_email'

/**
 * Sign in with X (Twitter). The email is shared only when your X app is allowed to ask
 * for it and the `users.email` scope is on; X sends only confirmed emails.
 */
export function x(options: XOptions): OAuthProvider {
  return {
    ...options,
    id: 'x',
    name: 'X',
    tokenAuth: 'basic',
    defaultScopes: ['users.read', 'tweet.read', 'users.email', 'offline.access'],
    endpoints: {
      authorization: 'https://x.com/i/oauth2/authorize',
      token: 'https://api.x.com/2/oauth2/token',
      revocation: 'https://api.x.com/2/oauth2/revoke',
      userInfo: USER,
    },
    getProfile: async (input) => {
      const body = record(await input.getJson(USER))
      const user = record(body.data)
      const email = text(user.confirmed_email)
      return {
        id: text(user.id) ?? '',
        email,
        emailVerified: email !== undefined,
        name: text(user.name) ?? text(user.username),
        image: text(user.profile_image_url),
        raw: user,
      }
    },
  }
}
