import { type AuthContext, AuthwardError } from '@authward/core'
import type { JwtAlgorithm, JwtOptions, ResolvedJwt } from './types'

const MINUTE = 60
const DAY = 86_400
/** Seconds an ID token lasts unless the provider says otherwise. */
export const DEFAULT_ID_TOKEN_LIFETIME: number = 10 * MINUTE
const ALGORITHMS: readonly JwtAlgorithm[] = ['ES256', 'EdDSA', 'RS256']

function fail(message: string): never {
  throw new AuthwardError('INTERNAL_ERROR', { message: `jwt: ${message}` })
}

function whole(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max)
    fail(`${label} must be a whole number of seconds from ${min} to ${max}.`)
  return value
}

/** Hosts that only ever mean this machine or a test (RFC 6761), where `http` is harmless. */
export function isLocalHost(hostname: string): boolean {
  const names = ['localhost', '127.0.0.1', '[::1]']
  return names.includes(hostname) || /\.(localhost|test)$/.test(hostname)
}

/** Clients look discovery up from a provider's issuer, so it must be a plain https URL. */
function checkProviderIssuer(issuer: string): void {
  const url = URL.canParse(issuer) ? new URL(issuer) : null
  const secure =
    url?.protocol === 'https:' || (url?.protocol === 'http:' && isLocalHost(url.hostname))
  if (!url || !secure || /[?#]/.test(issuer) || url.username || url.password)
    fail('with oidcProvider, issuer must be an https URL with no query, fragment or user info.')
}

function checkIssuer(issuer: string | undefined, provider: boolean): string | undefined {
  if (issuer === undefined) return undefined
  if (issuer.length === 0 || issuer.length > 255) fail('issuer must be 1 to 255 characters.')
  if (provider) checkProviderIssuer(issuer)
  return issuer
}

function checkAudience(
  audience: string | readonly string[] | undefined,
): string | readonly string[] | undefined {
  if (audience === undefined) return undefined
  const list = typeof audience === 'string' ? [audience] : audience
  if (list.length === 0 || list.length > 10 || list.some((a) => a.length === 0 || a.length > 255))
    fail('audience must be 1 to 10 values of 1 to 255 characters.')
  return audience
}

function defaultPayload(data: {
  readonly user: { email: string; emailVerified: boolean; name: string }
}): Record<string, unknown> {
  const { user } = data
  return { email: user.email, email_verified: user.emailVerified, name: user.name }
}

/** Fills in defaults and refuses unsafe options at start-up. */
export function resolveJwt(options: JwtOptions): ResolvedJwt {
  const algorithm = options.algorithm ?? 'ES256'
  if (!ALGORITHMS.includes(algorithm)) fail(`algorithm must be one of ${ALGORITHMS.join(', ')}.`)
  const expiresIn = whole(options.expiresIn ?? 15 * MINUTE, 30, DAY, 'expiresIn')
  const rotateEvery = whole(options.rotateEvery ?? 30 * DAY, DAY, 365 * DAY, 'rotateEvery')
  // A retired key must stay published until the last token it signed has expired.
  const idToken = options.oidcProvider
    ? (options.oidcProvider.idTokenExpiresIn ?? DEFAULT_ID_TOKEN_LIFETIME)
    : 0
  const longest = Math.max(expiresIn, idToken)
  const gracePeriod = whole(options.gracePeriod ?? DAY, longest, 30 * DAY, 'gracePeriod')
  const isProvider = options.oidcProvider !== undefined
  return {
    issuer: checkIssuer(options.issuer, isProvider),
    isProvider,
    audience: checkAudience(options.audience),
    expiresIn,
    algorithm,
    rotateEvery,
    gracePeriod,
    definePayload: options.definePayload ?? defaultPayload,
  }
}

/**
 * The issuer for this app: the option, or the base URL. A provider adds the auth path, because
 * clients look for discovery right under the issuer and that is where it is served.
 */
export function issuerOf(
  settings: ResolvedJwt,
  context: Pick<AuthContext, 'baseURL' | 'basePath'>,
): string {
  if (settings.issuer) return settings.issuer
  const { baseURL, basePath } = context
  if (!baseURL) fail('set issuer, or set baseURL to use it as the issuer.')
  return settings.isProvider ? `${baseURL}${basePath}` : baseURL
}

/** The audience for this app: the option, or the issuer. */
export function audienceOf(settings: ResolvedJwt, issuer: string): string | string[] {
  const { audience } = settings
  if (audience === undefined) return issuer
  return typeof audience === 'string' ? audience : [...audience]
}
