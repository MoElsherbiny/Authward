import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { oidcProfile, withParams } from './shared'

/** Options for {@link slack}. */
export interface SlackOptions extends ProviderOptions {
  /** Signs users in to this workspace id directly. */
  readonly team?: string
}

/**
 * Sign in with Slack, through OpenID Connect. PKCE is off: at Slack it is a one-way switch in
 * the app's settings, for exchanges without a client secret. The client secret, state and the
 * nonce in the ID token protect the sign-in instead.
 * @see https://docs.slack.dev/authentication/using-pkce/
 */
export function slack(options: SlackOptions): OAuthProvider {
  const userInfo = 'https://slack.com/api/openid.connect.userInfo'
  return {
    ...options,
    id: 'slack',
    name: 'Slack',
    oidc: true,
    pkce: options.pkce ?? false,
    defaultScopes: ['openid', 'profile', 'email'],
    endpoints: {
      authorization: 'https://slack.com/openid/connect/authorize',
      token: 'https://slack.com/api/openid.connect.token',
      userInfo,
      jwks: 'https://slack.com/openid/connect/keys',
      issuer: 'https://slack.com',
    },
    authorizationParams: withParams(options, { team: options.team }),
    getProfile: (input) => oidcProfile(input, userInfo),
  }
}
