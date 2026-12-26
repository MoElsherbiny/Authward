import type { OAuthProvider } from '../../src/oauth/types'
import type { AuthOptions } from '../../src/options/types'
import { google } from '../../src/social-providers'
import { MockProvider } from './mock-provider'
import { cookiesFrom, oauthAuth, signInWith } from './oauth-auth'
import { PROVIDER_CASES } from './provider-cases'

const routes = PROVIDER_CASES.find((item) => item.id === 'google')?.routes
export const ada = { sub: '7', email: 'ada@example.com', emailVerified: true, name: 'Ada' }
export const by = { provider: 'google' }

/** A user who signed in with Google, with their cookie and stored account row. */
export async function signedIn(
  over: Partial<OAuthProvider> = {},
  extra: Partial<AuthOptions> = {},
) {
  if (!routes) throw new Error('no google case')
  const mock = new MockProvider(routes)
  const { clientId, clientSecret } = mock
  const provider = { ...google({ clientId, clientSecret }), ...over }
  const { auth, adapter } = oauthAuth([provider], mock, extra)
  const { response } = await signInWith(auth, mock, ada, by)
  const cookie = cookiesFrom(response)
  const token = () =>
    auth.api.getAccessToken({ body: { providerId: 'google' }, headers: { cookie } })
  const account = () => adapter.tables.account?.[0] ?? {}
  return { auth, adapter, mock, cookie, token, account }
}
