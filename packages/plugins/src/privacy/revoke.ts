import {
  type Account,
  type AuthContext,
  type OAuthProvider,
  openColumn,
  type ProviderEndpoints,
  type SealedColumn,
} from '@authward/core'

const TIMEOUT_MS = 5000
const ACCESS: SealedColumn = { model: 'account', field: 'accessToken', purpose: 'oauth-tokens' }
const REFRESH: SealedColumn = { model: 'account', field: 'refreshToken', purpose: 'oauth-tokens' }

type AccountRow = Account & Record<string, unknown>

async function credentials(
  provider: OAuthProvider,
  endpoints: ProviderEndpoints,
): Promise<{ headers: Record<string, string>; params: Record<string, string> }> {
  const secret = provider.getClientSecret ? await provider.getClientSecret() : provider.clientSecret
  const methods = endpoints.tokenAuthMethods
  const basic =
    provider.tokenAuth === 'basic' ||
    (provider.tokenAuth === undefined &&
      methods !== undefined &&
      !methods.includes('client_secret_post') &&
      methods.includes('client_secret_basic'))
  if (secret !== undefined && basic) {
    const encoded = `${encodeURIComponent(provider.clientId)}:${encodeURIComponent(secret)}`
    return { headers: { authorization: `Basic ${btoa(encoded)}` }, params: {} }
  }
  const id = { [provider.clientIdParam ?? 'client_id']: provider.clientId }
  return { headers: {}, params: secret === undefined ? id : { ...id, client_secret: secret } }
}

async function sendRevocation(
  context: AuthContext,
  provider: OAuthProvider,
  token: string,
  hint: string,
): Promise<void> {
  const { fetch } = context.resolved
  if (provider.revokeToken) return provider.revokeToken({ token, hint, fetch })
  const endpoints =
    typeof provider.endpoints === 'function' ? await provider.endpoints(fetch) : provider.endpoints
  if (!endpoints.revocation) return
  const { headers, params } = await credentials(provider, endpoints)
  const response = await fetch(endpoints.revocation, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, token, token_type_hint: hint }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error',
  })
  if (!response.ok) throw new Error(`Provider answered ${response.status}.`)
}

/**
 * Asks each linked OAuth provider to revoke its grant after a user is anonymized. Best effort:
 * failures are logged and never block erasure.
 */
export async function revokeAccountGrants(
  context: AuthContext,
  accounts: readonly AccountRow[],
): Promise<void> {
  const work = accounts.flatMap((account) => {
    const provider = context.resolved.socialProviders.get(account.providerId)
    return provider ? [{ account, provider }] : []
  })
  if (work.length === 0) return
  await context.background('provider token revocation', () =>
    Promise.all(
      work.map(async ({ account, provider }) => {
        try {
          const refreshToken = await openColumn(context, REFRESH, account)
          if (refreshToken)
            return await sendRevocation(context, provider, refreshToken, 'refresh_token')
          const accessToken = await openColumn(context, ACCESS, account)
          if (accessToken) await sendRevocation(context, provider, accessToken, 'access_token')
        } catch (error) {
          context.logger.warn('A provider did not end its access', {
            provider: provider.id,
            error: error instanceof Error ? error.message : 'unknown',
          })
        }
      }),
    ),
  )
}
