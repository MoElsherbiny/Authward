import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { httpsOrigin, userInfoEmailProfile } from './shared'

/** Options for {@link salesforce}. */
export interface SalesforceOptions extends ProviderOptions {
  /**
   * Where users sign in: your My Domain, such as `https://acme.my.salesforce.com`, or
   * `https://test.salesforce.com` for sandboxes. Default `https://login.salesforce.com`.
   */
  readonly loginUrl?: string
  /** The `issuer` in your discovery document, when it differs from `loginUrl`. */
  readonly issuer?: string
}

/**
 * Sign in with Salesforce, through OpenID Connect. The email is verified only when userinfo
 * says so: Salesforce lists a known issue where the ID token always says true. No nonce is
 * sent, because its docs don't confirm one for this flow; state and PKCE bind the callback to
 * the browser. The profile picture needs an access token, so it is left in `raw`.
 * @throws AuthwardError INVALID_OPTIONS for a bad `loginUrl`
 * @see https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_using_openid_discovery_endpoint.htm&type=5
 * @see https://help.salesforce.com/s/issue?id=a028c00000qPwyFAAS&language=en_US
 */
export function salesforce(options: SalesforceOptions): OAuthProvider {
  const base = httpsOrigin(options.loginUrl ?? 'login.salesforce.com', 'salesforce.loginUrl')
  const userInfo = `${base}/services/oauth2/userinfo`
  return {
    ...options,
    id: 'salesforce',
    name: 'Salesforce',
    oidc: true,
    nonce: false,
    defaultScopes: ['openid', 'email', 'profile'],
    endpoints: {
      authorization: `${base}/services/oauth2/authorize`,
      token: `${base}/services/oauth2/token`,
      revocation: `${base}/services/oauth2/revoke`,
      userInfo,
      jwks: `${base}/id/keys`,
      issuer: options.issuer ?? base,
    },
    getProfile: async (input) => ({
      ...(await userInfoEmailProfile(input, userInfo)),
      image: undefined,
    }),
  }
}
