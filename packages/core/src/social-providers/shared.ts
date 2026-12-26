import { AuthwardError } from '../domain/errors'
import { claimTrue } from '../oauth/id-token'
import type { OAuthProfile, ProfileInput, ProviderOptions } from '../oauth/types'

/** A JSON object, or an empty one when the value is anything else. */
export function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** A non-empty string, or `undefined`. */
export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** A provider id that may come as a number, such as GitHub's. */
export function idText(value: unknown): string | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : text(value)
}

/**
 * Builds a profile from standard OpenID claims: `sub`, `email`, `email_verified`, `name`
 * and `picture`.
 * @throws AuthwardError USER_INFO_FAILED when `sub` is missing
 */
export function profileFromClaims(source: Readonly<Record<string, unknown>>): OAuthProfile {
  const id = idText(source.sub)
  if (!id) throw new AuthwardError('USER_INFO_FAILED')
  const email = text(source.email)
  return {
    id,
    email,
    emailVerified: email !== undefined && claimTrue(source.email_verified),
    name: text(source.name),
    image: text(source.picture),
    raw: source,
  }
}

/**
 * The profile of an OpenID provider. The verified ID token claims come first. The userinfo
 * endpoint fills in an email they leave out, as OpenID allows, and only when it is about the
 * same `sub`. Without an ID token, userinfo is all there is.
 * @throws AuthwardError USER_INFO_FAILED
 */
export async function oidcProfile(
  input: ProfileInput,
  userInfo: string | undefined,
): Promise<OAuthProfile> {
  const { claims } = input
  if (!claims) {
    if (!userInfo) throw new AuthwardError('USER_INFO_FAILED')
    return profileFromClaims(record(await input.getJson(userInfo)))
  }
  if (claims.email || !userInfo || !input.tokens.accessToken) return profileFromClaims(claims)
  // The token already proves who signed in, so a userinfo outage doesn't stop a known user.
  const info = record(await input.getJson(userInfo).catch(() => undefined))
  if (info.sub !== claims.sub) return profileFromClaims(claims)
  // Whether the email is verified must come from the same place as the email.
  return profileFromClaims({
    ...info,
    ...claims,
    email_verified: info.email_verified,
    email: info.email,
  })
}

/**
 * The profile of an OpenID provider whose userinfo endpoint is the source for the email. The
 * ID token proves who signed in. The email counts as verified only when userinfo, about the
 * same `sub`, says so in the same answer.
 * @throws AuthwardError USER_INFO_FAILED
 */
export async function userInfoEmailProfile(
  input: ProfileInput,
  userInfo: string,
): Promise<OAuthProfile> {
  const { claims } = input
  if (!claims) return profileFromClaims(record(await input.getJson(userInfo)))
  const known = { ...claims, email_verified: false }
  if (!input.tokens.accessToken) return profileFromClaims(known)
  const info = record(await input.getJson(userInfo).catch(() => undefined))
  if (info.sub !== claims.sub) return profileFromClaims(known)
  return profileFromClaims(text(info.email) ? { ...claims, ...info } : { ...info, ...known })
}

/**
 * Reads a host or an https URL from an option and returns its origin.
 * @param option the option's name, for the error
 * @throws AuthwardError INVALID_OPTIONS when it is not https, or has a path, query or login
 */
export function httpsOrigin(value: string, option: string): string {
  let url: URL | undefined
  try {
    url = new URL(value.includes('://') ? value : `https://${value}`)
  } catch {
    url = undefined
  }
  const extra = url && `${url.username}${url.password}${url.search}${url.hash}`
  if (url?.protocol !== 'https:' || url.pathname !== '/' || extra !== '')
    throw new AuthwardError('INVALID_OPTIONS', {
      message: `${option}: pass an https host without a path or credentials.`,
    })
  return url.origin
}

/** Joins provider-specific authorization values with the app's own. */
export function withParams(
  options: ProviderOptions,
  extra: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string>> {
  const params: Record<string, string> = {}
  for (const [key, value] of Object.entries(extra)) if (value !== undefined) params[key] = value
  return { ...params, ...options.authorizationParams }
}
