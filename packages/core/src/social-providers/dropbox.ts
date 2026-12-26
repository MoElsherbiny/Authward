import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { endsAccessToken } from './revocation'
import { profileFromClaims, text, withParams } from './shared'

/** Options for {@link dropbox}. */
export interface DropboxOptions extends ProviderOptions {
  /** `offline` asks for a refresh token. */
  readonly accessType?: 'offline' | 'online'
}

/**
 * Sign in with Dropbox, through OpenID Connect. The email is verified when `email_verified`
 * is true; Dropbox makes users verify their email before it signs them in. Its docs don't
 * mention a nonce, so none is sent; state and PKCE bind the callback to the browser.
 * @see https://docs.dropboxapi.com/dropbox-api/docs/oidc
 */
export function dropbox(options: DropboxOptions): OAuthProvider {
  const provider: OAuthProvider = {
    ...options,
    id: 'dropbox',
    name: 'Dropbox',
    oidc: true,
    nonce: false,
    defaultScopes: ['openid', 'email', 'profile'],
    endpoints: {
      authorization: 'https://www.dropbox.com/oauth2/authorize',
      token: 'https://api.dropboxapi.com/oauth2/token',
      jwks: 'https://www.dropbox.com/.well-known/jwks',
      issuer: 'https://www.dropbox.com',
    },
    authorizationParams: withParams(options, { token_access_type: options.accessType }),
    getProfile: async ({ claims = {} as Record<string, unknown> }) => {
      const parts = [text(claims.given_name), text(claims.family_name)].filter(Boolean)
      const profile = profileFromClaims(claims)
      return { ...profile, name: profile.name ?? text(parts.join(' ')) }
    },
  }
  return endsAccessToken(provider, (token) => ({
    url: 'https://api.dropboxapi.com/2/auth/token/revoke',
    init: { method: 'POST', headers: { authorization: `Bearer ${token}` } },
  }))
}
