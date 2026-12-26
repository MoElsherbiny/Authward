import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text, withParams } from './shared'

/** Options for {@link reddit}. */
export interface RedditOptions extends ProviderOptions {
  /** `permanent` asks for a refresh token. Default `temporary`. */
  readonly duration?: 'permanent' | 'temporary'
  /** Reddit asks for a unique one, such as `web:com.example.app:v1.0 (by /u/you)`. */
  readonly userAgent?: string
}

const ME = 'https://oauth.reddit.com/api/v1/me'

/**
 * Sign in with Reddit. Reddit never shares an email, so it can't create a user on its own:
 * new users get `EMAIL_NOT_FOUND`. Signed-in users can link it.
 * @see https://github.com/reddit-archive/reddit/wiki/OAuth2
 */
export function reddit(options: RedditOptions): OAuthProvider {
  const headers = { 'user-agent': options.userAgent ?? 'web:authward:v1' }
  return {
    ...options,
    id: 'reddit',
    name: 'Reddit',
    tokenAuth: 'basic',
    tokenHeaders: headers,
    defaultScopes: ['identity'],
    endpoints: {
      authorization: 'https://www.reddit.com/api/v1/authorize',
      token: 'https://www.reddit.com/api/v1/access_token',
      revocation: 'https://www.reddit.com/api/v1/revoke_token',
      userInfo: ME,
    },
    authorizationParams: withParams(options, { duration: options.duration }),
    getProfile: async (input) => {
      const user = record(await input.getJson(ME, { headers }))
      return {
        id: text(user.id) ?? '',
        email: undefined,
        emailVerified: false,
        name: text(user.name),
        image: undefined,
        raw: user,
      }
    },
  }
}
