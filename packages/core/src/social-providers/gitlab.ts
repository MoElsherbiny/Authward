import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { httpsOrigin, oidcProfile } from './shared'

/** Options for {@link gitlab}. */
export interface GitLabOptions extends ProviderOptions {
  /** Your GitLab's address, for self-managed GitLab. Default `https://gitlab.com`. */
  readonly issuer?: string
}

/** Sign in with GitLab, through OpenID Connect. Works with self-managed GitLab too. */
export function gitlab(options: GitLabOptions): OAuthProvider {
  const issuer = options.issuer
    ? httpsOrigin(options.issuer, 'gitlab.issuer')
    : 'https://gitlab.com'
  return {
    ...options,
    id: 'gitlab',
    name: 'GitLab',
    oidc: true,
    defaultScopes: ['openid', 'profile', 'email'],
    endpoints: {
      authorization: `${issuer}/oauth/authorize`,
      token: `${issuer}/oauth/token`,
      revocation: `${issuer}/oauth/revoke`,
      userInfo: `${issuer}/oauth/userinfo`,
      jwks: `${issuer}/oauth/discovery/keys`,
      issuer,
    },
    getProfile: (input) => oidcProfile(input, `${issuer}/oauth/userinfo`),
  }
}
