import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { record, text, withParams } from './shared'

/** Options for {@link discord}. */
export interface DiscordOptions extends ProviderOptions {
  /** `none` skips the consent screen for users who approved before. */
  readonly prompt?: 'none' | 'consent'
}

const API = 'https://discord.com/api'

/** Sign in with Discord. */
export function discord(options: DiscordOptions): OAuthProvider {
  return {
    ...options,
    id: 'discord',
    name: 'Discord',
    defaultScopes: ['identify', 'email'],
    endpoints: {
      authorization: 'https://discord.com/oauth2/authorize',
      token: `${API}/oauth2/token`,
      revocation: `${API}/oauth2/token/revoke`,
      userInfo: `${API}/users/@me`,
    },
    authorizationParams: withParams(options, { prompt: options.prompt }),
    getProfile: async (input) => {
      const user = record(await input.getJson(`${API}/users/@me`))
      const id = text(user.id) ?? ''
      const email = text(user.email)
      const avatar = text(user.avatar)
      return {
        id,
        email,
        emailVerified: email !== undefined && user.verified === true,
        name: text(user.global_name) ?? text(user.username),
        image: avatar ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.png` : undefined,
        raw: user,
      }
    },
  }
}
