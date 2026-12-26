import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text } from './shared'

/** Options for {@link amazon}. */
export interface AmazonOptions extends ProviderOptions {}

const PROFILE = 'https://api.amazon.com/user/profile'

/**
 * Sign in with Amazon. Amazon's docs don't say the email is checked, so it counts as
 * unverified.
 * @see https://developer.amazon.com/docs/login-with-amazon/authorization-code-grant.html
 */
export function amazon(options: AmazonOptions): OAuthProvider {
  return {
    ...options,
    id: 'amazon',
    name: 'Amazon',
    defaultScopes: ['profile'],
    endpoints: {
      authorization: 'https://www.amazon.com/ap/oa',
      token: 'https://api.amazon.com/auth/o2/token',
      userInfo: PROFILE,
    },
    getProfile: async (input) => {
      const user = record(await input.getJson(PROFILE))
      return {
        id: text(user.user_id) ?? '',
        email: text(user.email),
        emailVerified: false,
        name: text(user.name),
        image: undefined,
        raw: user,
      }
    },
  }
}
