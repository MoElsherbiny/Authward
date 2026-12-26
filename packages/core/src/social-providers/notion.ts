import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { basicAuth, endsAccessToken } from './revocation'
import { record, text, withParams } from './shared'

/** Options for {@link notion}. */
export interface NotionOptions extends ProviderOptions {}

const API = 'https://api.notion.com/v1/oauth'
const VERSION = { 'notion-version': '2026-12-01' }

/**
 * Sign in with Notion. The profile comes with the tokens. Turn on the user capability with
 * email addresses for your connection, or there is no email. The email is verified when
 * Notion's `person.email_verified` is true.
 * @see https://developers.notion.com/reference/create-a-token
 */
export function notion(options: NotionOptions): OAuthProvider {
  const provider: OAuthProvider = {
    ...options,
    id: 'notion',
    name: 'Notion',
    tokenAuth: 'basic',
    tokenFormat: 'json',
    tokenHeaders: VERSION,
    defaultScopes: [],
    endpoints: { authorization: `${API}/authorize`, token: `${API}/token` },
    authorizationParams: withParams(options, { owner: 'user' }),
    getProfile: async ({ tokens }) => {
      const user = record(record(tokens.raw.owner).user)
      const person = record(user.person)
      const email = text(person.email)
      return {
        id: text(user.id) ?? '',
        email,
        emailVerified: email !== undefined && person.email_verified === true,
        name: text(user.name),
        image: text(user.avatar_url),
        raw: user,
      }
    },
  }
  return endsAccessToken(provider, (token) => ({
    url: `${API}/revoke`,
    init: {
      method: 'POST',
      headers: {
        ...VERSION,
        authorization: basicAuth(options.clientId, options.clientSecret),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ token }),
    },
  }))
}
