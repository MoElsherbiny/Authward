import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { profileFromClaims, record, text } from './shared'

/** Options for {@link paypal}. */
export interface PayPalOptions extends ProviderOptions {
  /** Which PayPal to use. Default `live`. */
  readonly environment?: 'live' | 'sandbox'
}

/**
 * Sign in with PayPal. The email is verified when userinfo's `email_verified` is true. PayPal
 * must approve the scopes before your app goes live.
 * @see https://developer.paypal.com/docs/log-in-with-paypal/integrate/
 */
export function paypal(options: PayPalOptions): OAuthProvider {
  const sandbox = options.environment === 'sandbox'
  const api = sandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com'
  const userInfo = `${api}/v1/identity/openidconnect/userinfo`
  return {
    ...options,
    id: 'paypal',
    name: 'PayPal',
    tokenAuth: 'basic',
    defaultScopes: ['openid', 'profile', 'email'],
    endpoints: {
      authorization: `https://www.${sandbox ? 'sandbox.' : ''}paypal.com/connect`,
      token: `${api}/v1/oauth2/token`,
      userInfo,
      // PayPal publishes this address for the live service only.
      ...(sandbox ? {} : { revocation: 'https://api.paypal.com/v1/oauth2/revoke' }),
    },
    getProfile: async (input) => {
      const user = record(await input.getJson(userInfo))
      return profileFromClaims({ ...user, sub: text(user.sub) ?? text(user.user_id) })
    },
  }
}
