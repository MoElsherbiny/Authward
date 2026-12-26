import { refreshTokens } from '../oauth/client'
import type { OAuthProvider } from '../oauth/types'

const TIMEOUT_MS = 5000

/** The request that ends one access token. */
export interface RevocationRequest {
  readonly url: string
  readonly init: RequestInit
}

/** A Basic `authorization` header made from a client id and secret. */
export function basicAuth(clientId: string, clientSecret: string | undefined): string {
  const secret = encodeURIComponent(clientSecret ?? '')
  return `Basic ${btoa(`${encodeURIComponent(clientId)}:${secret}`)}`
}

/**
 * Adds `revokeToken` for a provider that ends access tokens only. When Authward holds a
 * refresh token, it is first exchanged for a fresh access token, and that one is ended.
 * @param request builds the provider's own request from the access token
 */
export function endsAccessToken(
  provider: OAuthProvider,
  request: (accessToken: string) => RevocationRequest,
): OAuthProvider {
  return {
    ...provider,
    revokeToken: async ({ token, hint, fetch }) => {
      const accessToken =
        hint === 'refresh_token'
          ? (await refreshTokens(provider, fetch, token, new Date())).accessToken
          : token
      const { url, init } = request(accessToken)
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error',
      })
      if (!response.ok) throw new Error(`Provider answered ${response.status}.`)
    },
  }
}
