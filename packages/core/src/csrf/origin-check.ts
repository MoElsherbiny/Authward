import { AuthwardError } from '../domain/errors'
import type { HttpMethod } from '../http/endpoint'
import { isTrustedOrigin } from '../options/origin-pattern'
import type { AuthContext } from '../services/context'

/** The parts of a call the Origin check reads. */
export interface OriginCheckInput {
  readonly method: HttpMethod
  readonly headers: Headers
  readonly request: Request | undefined
}

const SAFE_METHODS = new Set<string>(['GET', 'HEAD', 'OPTIONS'])
const SAME_SITE_FETCH = new Set(['same-origin', 'none'])

function originOf(value: string | null): string | null {
  if (!value) return null
  try {
    const origin = new URL(value).origin
    return origin === 'null' ? null : origin
  } catch {
    return null
  }
}

function expectedOrigins(context: AuthContext, input: OriginCheckInput): Set<string> {
  const origins = new Set(context.trustedOrigins)
  if (context.baseURL) origins.add(context.baseURL)
  else if (input.request) origins.add(new URL(input.request.url).origin)
  return origins
}

function sameHost(origin: string, headers: Headers): boolean {
  const host = headers.get('x-forwarded-host') ?? headers.get('host')
  return host !== null && new URL(origin).host === host
}

/** A call with no usable origin passes only when it cannot be a forged browser request. */
function allowedWithoutOrigin(input: OriginCheckInput, rawOrigin: string | null): boolean {
  if (rawOrigin === 'null') return false
  if (input.request === undefined) return true
  const site = input.headers.get('sec-fetch-site')
  if (site !== null) return SAME_SITE_FETCH.has(site)
  return !input.headers.has('cookie')
}

/**
 * Stops cross-site request forgery. Every state-changing call must come from the
 * app's own origin or a trusted origin, read from `Origin`, then `Referer`.
 *
 * A call that sends neither header is allowed only when it cannot be a forged
 * browser request: a server call through `auth.api` with no request, a browser
 * fetch that says it is same-origin, or a request with no cookies to ride on.
 * @throws AuthwardError INVALID_ORIGIN
 */
export function checkOrigin(input: OriginCheckInput, context: AuthContext): void {
  if (context.resolved.disableCSRFCheck || SAFE_METHODS.has(input.method)) return
  const { headers } = input
  const rawOrigin = headers.get('origin')
  const parsedOrigin = originOf(rawOrigin)
  if (rawOrigin !== null && parsedOrigin === null) throw new AuthwardError('INVALID_ORIGIN')
  const origin = parsedOrigin ?? originOf(headers.get('referer'))

  if (origin === null) {
    if (allowedWithoutOrigin(input, rawOrigin)) return
    throw new AuthwardError('INVALID_ORIGIN')
  }

  if (isTrustedOrigin(origin, expectedOrigins(context, input))) return
  const serverCallWithoutBase = input.request === undefined && context.baseURL === undefined
  if (serverCallWithoutBase && sameHost(origin, headers)) return
  throw new AuthwardError('INVALID_ORIGIN')
}
