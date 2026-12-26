import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text } from './shared'

/**
 * The Graph API version used unless the app picks one.
 * @see https://developers.facebook.com/docs/graph-api/changelog/
 */
export const FACEBOOK_VERSION: string = 'v26.0'

/**
 * The day {@link FACEBOOK_VERSION} stops working: two years after the next version, v27.0,
 * came out on November 4, 2026. A test fails six months before it.
 * @see https://developers.facebook.com/docs/graph-api/guides/versioning/
 */
export const FACEBOOK_VERSION_EXPIRES: string = '2028-11-04'

/** Options for {@link facebook}. */
export interface FacebookOptions extends ProviderOptions {
  /** Graph API version. Default `v26.0`. */
  readonly version?: string
}

/**
 * Sign in with Facebook. Facebook does not say whether an email was checked, so emails
 * count as unverified and accounts are never linked by email automatically.
 */
export function facebook(options: FacebookOptions): OAuthProvider {
  const version = options.version ?? FACEBOOK_VERSION
  const graph = `https://graph.facebook.com/${version}`
  const userInfo = `${graph}/me?fields=id,name,email,picture`
  return {
    ...options,
    id: 'facebook',
    name: 'Facebook',
    defaultScopes: ['email', 'public_profile'],
    scopeSeparator: ',',
    endpoints: {
      authorization: `https://www.facebook.com/${version}/dialog/oauth`,
      token: `${graph}/oauth/access_token`,
      userInfo,
    },
    getProfile: async (input) => {
      const user = record(await input.getJson(userInfo))
      const picture = record(record(user.picture).data)
      return {
        id: text(user.id) ?? '',
        email: text(user.email),
        emailVerified: false,
        name: text(user.name),
        image: text(picture.url),
        raw: user,
      }
    },
  }
}
