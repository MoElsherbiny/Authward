import type { Account } from '../domain/models'
import type { AuthContext } from '../services/context'
import { clientCredentials, providerEndpoints } from './client'
import { readTokens } from './token-store'
import type { OAuthProvider } from './types'

const TIMEOUT_MS = 5000

type AccountRow = Account & Record<string, unknown>

async function send(context: AuthContext, provider: OAuthProvider, token: string, hint: string) {
  const { fetch } = context.resolved
  if (provider.revokeToken) return provider.revokeToken({ token, hint, fetch })
  const { revocation } = await providerEndpoints(provider, fetch)
  if (!revocation) return
  const { headers, params } = await clientCredentials(provider)
  const response = await fetch(revocation, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, token, token_type_hint: hint }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error',
  })
  if (!response.ok) throw new Error(`Provider answered ${response.status}.`)
}

/**
 * Asks each provider to end the access it gave, after an account was unlinked or its user
 * deleted. Best effort: a provider that can't or won't is logged, and nothing else fails.
 * @param accounts the rows as they were before they were deleted
 */
export async function revokeGrants(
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
          const tokens = await readTokens(context, account)
          // Ending the refresh token ends the whole grant at most providers.
          if (tokens.refreshToken)
            await send(context, provider, tokens.refreshToken, 'refresh_token')
          else if (tokens.accessToken)
            await send(context, provider, tokens.accessToken, 'access_token')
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
