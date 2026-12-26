import { AuthwardError } from '../domain/errors'
import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { httpsOrigin, oidcProfile } from './shared'

/** Options for {@link cognito}. */
export interface CognitoOptions extends ProviderOptions {
  /** Your user pool's domain, such as `myapp.auth.us-east-1.amazoncognito.com`. */
  readonly domain: string
  /** The user pool id, such as `us-east-1_AbCdEf123`. */
  readonly userPoolId: string
}

const POOL_ID = /^([a-z]{2}(?:-[a-z]+)+-\d+)_[0-9A-Za-z]+$/

/**
 * Sign in with an Amazon Cognito user pool, through OpenID Connect. The email is verified
 * when the `email_verified` claim is true. Your pool's admins and its attribute mappings can
 * set that claim, so trust it as much as you trust them.
 * @throws AuthwardError INVALID_OPTIONS for a bad domain or user pool id
 * @see https://docs.aws.amazon.com/cognito/latest/developerguide/federation-endpoints.html
 */
export function cognito(options: CognitoOptions): OAuthProvider {
  const domain = httpsOrigin(options.domain, 'cognito.domain')
  const region = POOL_ID.exec(options.userPoolId)?.[1]
  if (!region)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'cognito.userPoolId: pass an id such as us-east-1_AbCdEf123.',
    })
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${options.userPoolId}`
  // A pool can be switched to this newer issuer, which serves the same keys.
  const updated = `https://issuer-cognito-idp.${region}.amazonaws.com/${options.userPoolId}`
  const userInfo = `${domain}/oauth2/userInfo`
  return {
    ...options,
    id: 'cognito',
    name: 'Amazon Cognito',
    oidc: true,
    ...(options.clientSecret ? { tokenAuth: 'basic' } : {}),
    defaultScopes: ['openid', 'email', 'profile'],
    endpoints: {
      authorization: `${domain}/oauth2/authorize`,
      token: `${domain}/oauth2/token`,
      revocation: `${domain}/oauth2/revoke`,
      userInfo,
      jwks: `${issuer}/.well-known/jwks.json`,
      issuer: (iss) => iss === issuer || iss === updated,
    },
    getProfile: (input) => oidcProfile(input, userInfo),
  }
}
