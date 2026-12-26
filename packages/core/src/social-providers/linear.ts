import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text } from './shared'

/** Options for {@link linear}. */
export interface LinearOptions extends ProviderOptions {}

const GRAPHQL = 'https://api.linear.app/graphql'

/**
 * Sign in with Linear. Linear has no userinfo endpoint, so the profile comes from its GraphQL
 * API. Linear doesn't say whether the email was checked, so it counts as unverified.
 * @see https://linear.app/developers/oauth-2-0-authentication
 */
export function linear(options: LinearOptions): OAuthProvider {
  return {
    ...options,
    id: 'linear',
    name: 'Linear',
    scopeSeparator: ',',
    defaultScopes: ['read'],
    endpoints: {
      authorization: 'https://linear.app/oauth/authorize',
      token: 'https://api.linear.app/oauth/token',
      revocation: 'https://api.linear.app/oauth/revoke',
    },
    getProfile: async (input) => {
      const answer = await input.getJson(GRAPHQL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: '{ viewer { id name email } }' }),
      })
      const user = record(record(record(answer).data).viewer)
      return {
        id: text(user.id) ?? '',
        email: text(user.email),
        emailVerified: false,
        name: text(user.name),
        image: undefined,
        raw: user,
      }
    },
  }
}
