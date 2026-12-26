import { AuthwardError } from '../domain/errors'
import type { OAuthProfile, OAuthProvider, ProviderOptions } from '../oauth/types'
import { oidcProfile, withParams } from './shared'

/** Options for {@link google}. */
export interface GoogleOptions extends ProviderOptions {
  /** `offline` asks for a refresh token. */
  readonly accessType?: 'offline' | 'online'
  /** Such as `select_account` or `consent`. */
  readonly prompt?: string
  /**
   * Limits sign-in to one Google Workspace domain, or to any Workspace account with `*`.
   * The verified `hd` claim is checked on every sign-in, not only asked for.
   */
  readonly hd?: string
}

const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com'])

/**
 * The `hd` parameter only changes Google's account picker, and anyone can remove it from the
 * URL. The claim in Google's answer is what proves the domain.
 */
function checkDomain(profile: OAuthProfile, hd: string | undefined): OAuthProfile {
  if (hd === undefined) return profile
  const claim = (profile.raw as { hd?: unknown }).hd
  const allowed =
    typeof claim === 'string' && (hd === '*' || claim.toLowerCase() === hd.toLowerCase())
  if (!allowed) throw new AuthwardError('ACCESS_DENIED')
  return profile
}

/** Sign in with Google, through OpenID Connect. */
export function google(options: GoogleOptions): OAuthProvider {
  return {
    ...options,
    id: 'google',
    name: 'Google',
    oidc: true,
    defaultScopes: ['openid', 'email', 'profile'],
    endpoints: {
      authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      revocation: 'https://oauth2.googleapis.com/revoke',
      userInfo: 'https://openidconnect.googleapis.com/v1/userinfo',
      jwks: 'https://www.googleapis.com/oauth2/v3/certs',
      issuer: (iss) => ISSUERS.has(iss),
    },
    authorizationParams: withParams(options, {
      access_type: options.accessType,
      prompt: options.prompt,
      hd: options.hd,
    }),
    getProfile: async (input) =>
      checkDomain(
        await oidcProfile(input, 'https://openidconnect.googleapis.com/v1/userinfo'),
        options.hd,
      ),
  }
}
