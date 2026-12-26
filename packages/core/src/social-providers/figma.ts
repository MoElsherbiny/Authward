import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text } from './shared'

/** Options for {@link figma}. */
export interface FigmaOptions extends ProviderOptions {}

const ME = 'https://api.figma.com/v1/me'

/**
 * Sign in with Figma. Figma doesn't say whether the email was checked, so it counts as
 * unverified.
 * @see https://developers.figma.com/docs/rest-api/oauth-apps/
 */
export function figma(options: FigmaOptions): OAuthProvider {
  return {
    ...options,
    id: 'figma',
    name: 'Figma',
    tokenAuth: 'basic',
    defaultScopes: ['current_user:read'],
    endpoints: {
      authorization: 'https://www.figma.com/oauth',
      token: 'https://api.figma.com/v1/oauth/token',
      refresh: 'https://api.figma.com/v1/oauth/refresh',
      userInfo: ME,
    },
    getProfile: async (input) => {
      const user = record(await input.getJson(ME))
      return {
        id: text(user.id) ?? '',
        email: text(user.email),
        emailVerified: false,
        name: text(user.handle),
        image: text(user.img_url),
        raw: user,
      }
    },
  }
}
