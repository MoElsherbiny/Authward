import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text, withParams } from './shared'

/** Options for {@link atlassian}. */
export interface AtlassianOptions extends ProviderOptions {}

const ME = 'https://api.atlassian.com/me'

/**
 * Sign in with Atlassian. Add the User Identity API to your app, which grants `read:me`.
 * Atlassian doesn't say whether the email was checked, so it counts as unverified. Add the
 * `offline_access` scope for a refresh token.
 * @see https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/
 */
export function atlassian(options: AtlassianOptions): OAuthProvider {
  return {
    ...options,
    id: 'atlassian',
    name: 'Atlassian',
    tokenFormat: 'json',
    defaultScopes: ['read:me'],
    endpoints: {
      authorization: 'https://auth.atlassian.com/authorize',
      token: 'https://auth.atlassian.com/oauth/token',
      userInfo: ME,
    },
    authorizationParams: withParams(options, {
      audience: 'api.atlassian.com',
      prompt: 'consent',
    }),
    getProfile: async (input) => {
      const user = record(await input.getJson(ME))
      return {
        id: text(user.account_id) ?? '',
        email: text(user.email),
        emailVerified: false,
        name: text(user.name),
        image: text(user.picture),
        raw: user,
      }
    },
  }
}
