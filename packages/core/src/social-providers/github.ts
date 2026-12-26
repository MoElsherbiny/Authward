import type { OAuthProfile, OAuthProvider, ProfileInput, ProviderOptions } from '../oauth/types'
import { basicAuth, endsAccessToken } from './revocation'
import { httpsOrigin, idText, record, text } from './shared'

/** Options for {@link github}. */
export interface GitHubOptions extends ProviderOptions {
  /** Your GitHub Enterprise Server's address, such as `https://github.example.com`. */
  readonly baseURL?: string
}

const HEADERS = { accept: 'application/vnd.github+json', 'user-agent': 'authward' }

interface GitHubEmail {
  readonly email: string | undefined
  readonly primary: boolean
  readonly verified: boolean
}

async function emails(input: ProfileInput, api: string): Promise<GitHubEmail[]> {
  const list = await input.getJson(`${api}/user/emails`, { headers: HEADERS }).catch(() => [])
  if (!Array.isArray(list)) return []
  return list.map((item) => {
    const entry = record(item)
    return {
      email: text(entry.email),
      primary: entry.primary === true,
      verified: entry.verified === true,
    }
  })
}

async function profile(input: ProfileInput, api: string): Promise<OAuthProfile> {
  const user = record(await input.getJson(`${api}/user`, { headers: HEADERS }))
  const list = await emails(input, api)
  const primary = list.find((entry) => entry.primary && entry.email)
  const email = primary?.email ?? text(user.email)
  const verified = list.some((entry) => entry.email === email && entry.verified)
  return {
    id: idText(user.id) ?? '',
    email,
    emailVerified: email !== undefined && verified,
    name: text(user.name) ?? text(user.login),
    image: text(user.avatar_url),
    raw: user,
  }
}

/**
 * Sign in with GitHub. GitHub has no ID token, so the email comes from `/user/emails` and
 * counts as verified only when GitHub says so.
 *
 * With `baseURL`, PKCE is off, because GitHub Enterprise Server's docs say it is not
 * supported there. State and the client secret protect the sign-in. Set `pkce: true` once
 * your server supports it.
 * @throws AuthwardError INVALID_OPTIONS for a bad `baseURL`
 * @see https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
 * @see https://docs.github.com/en/enterprise-server@latest/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
 */
export function github(options: GitHubOptions): OAuthProvider {
  const own = options.baseURL ? httpsOrigin(options.baseURL, 'github.baseURL') : undefined
  const web = own ?? 'https://github.com'
  const api = own ? `${own}/api/v3` : 'https://api.github.com'
  const provider: OAuthProvider = {
    ...options,
    id: 'github',
    name: 'GitHub',
    ...(own ? { pkce: options.pkce ?? false } : {}),
    defaultScopes: ['read:user', 'user:email'],
    endpoints: {
      authorization: `${web}/login/oauth/authorize`,
      token: `${web}/login/oauth/access_token`,
      userInfo: `${api}/user`,
    },
    getProfile: (input) => profile(input, api),
  }
  return endsAccessToken(provider, (token) => ({
    url: `${api}/applications/${encodeURIComponent(options.clientId)}/grant`,
    init: {
      method: 'DELETE',
      headers: {
        ...HEADERS,
        authorization: basicAuth(options.clientId, options.clientSecret),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ access_token: token }),
    },
  }))
}
