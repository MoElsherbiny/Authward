import { AuthwardError } from '../domain/errors'
import { claimTrue } from '../oauth/id-token'
import type { IdTokenClaims, OAuthProvider, ProviderOptions } from '../oauth/types'
import { oidcProfile, text, withParams } from './shared'

/**
 * Where Microsoft signs users in: the global service, US Government, or China by 21Vianet.
 * @see https://learn.microsoft.com/en-us/entra/identity-platform/authentication-national-cloud
 */
export type MicrosoftAuthority =
  | 'https://login.microsoftonline.com'
  | 'https://login.microsoftonline.us'
  | 'https://login.partner.microsoftonline.cn'

/** Options for {@link microsoft}. */
export interface MicrosoftOptions extends ProviderOptions {
  /** A tenant id, or `common`, `organizations` or `consumers`. Default `common`. */
  readonly tenantId?: string
  /** The cloud your app is registered in. Default `https://login.microsoftonline.com`. */
  readonly authority?: MicrosoftAuthority
  /** The `prompt` sent to Microsoft, such as `select_account` or `consent`. */
  readonly prompt?: string
}

/** Each cloud's userinfo endpoint, from its discovery document. */
const USER_INFO: Readonly<Record<MicrosoftAuthority, string>> = {
  'https://login.microsoftonline.com': 'https://graph.microsoft.com/oidc/userinfo',
  'https://login.microsoftonline.us': 'https://graph.microsoft.com/oidc/userinfo',
  'https://login.partner.microsoftonline.cn':
    'https://microsoftgraph.chinacloudapi.cn/oidc/userinfo',
}
const TENANT_ID = /^[0-9a-f-]{36}$/
/** Microsoft Entra fixed tenant ID for personal Microsoft accounts (MSA). */
const MSA_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'

/** The issuer must name the token's own tenant, and the configured one when there is one. */
function issuerCheck(authority: string, tenant: string) {
  return (iss: string, claims: IdTokenClaims): boolean => {
    const { tid } = claims
    if (typeof tid !== 'string' || !TENANT_ID.test(tid)) return false
    if (iss !== `${authority}/${tid}/v2.0`) return false
    if (tenant === 'common') return true
    if (tenant === 'organizations') return tid !== MSA_TENANT
    if (tenant === 'consumers') return tid === MSA_TENANT
    return tid === tenant
  }
}

/**
 * Sign in with Microsoft Entra ID, for work, school and personal accounts. Microsoft
 * does not say an email is verified unless you turn on the `xms_edov` optional claim,
 * so emails count as unverified otherwise and accounts are not linked by email.
 * @throws AuthwardError INVALID_OPTIONS for an unknown `authority`
 */
export function microsoft(options: MicrosoftOptions): OAuthProvider {
  const tenant = options.tenantId ?? 'common'
  const authority = options.authority ?? 'https://login.microsoftonline.com'
  const userInfo = USER_INFO[authority]
  if (!userInfo)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: `microsoft.authority: use one of ${Object.keys(USER_INFO).join(', ')}.`,
    })
  const base = `${authority}/${encodeURIComponent(tenant)}`
  return {
    ...options,
    id: 'microsoft',
    name: 'Microsoft',
    oidc: true,
    defaultScopes: ['openid', 'profile', 'email', 'offline_access'],
    endpoints: {
      authorization: `${base}/oauth2/v2.0/authorize`,
      token: `${base}/oauth2/v2.0/token`,
      userInfo,
      jwks: `${base}/discovery/v2.0/keys`,
      issuer: issuerCheck(authority, tenant),
    },
    authorizationParams: withParams(options, { prompt: options.prompt }),
    getProfile: async (input) => {
      const profile = await oidcProfile(input, userInfo)
      const fallback = text(input.claims?.preferred_username)
      const email = profile.email ?? (fallback?.includes('@') ? fallback : undefined)
      return {
        ...profile,
        email,
        // `xms_edov` is about the `email` claim, never about a user name used in its place.
        emailVerified: Boolean(input.claims?.email) && claimTrue(input.claims?.xms_edov),
      }
    },
  }
}
