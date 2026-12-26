import { AuthwardError, isAuthwardError } from '../domain/errors'
import { isRedirect, type Redirect } from './endpoint'

/**
 * Set on every auth answer unless the endpoint set its own. Auth answers are JSON or
 * redirects, so they load nothing and are never framed: the policy says exactly that.
 * `no-referrer` keeps tokens in auth URLs out of the Referer sent to other sites.
 */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
}

function withSecurityHeaders(headers: Headers): Headers {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value)
  }
  return headers
}

/** Copies headers, appending Set-Cookie so no cookie is lost. */
export function mergeHeaders(target: Headers, source: Headers): Headers {
  for (const cookie of source.getSetCookie()) target.append('set-cookie', cookie)
  for (const [name, value] of source) {
    if (name !== 'set-cookie') target.set(name, value)
  }
  return target
}

/** A JSON response that is never cached and never sniffed. */
export function jsonResponse(
  data: unknown,
  status = 200,
  headers: Headers = new Headers(),
): Response {
  const merged = withSecurityHeaders(mergeHeaders(new Headers(), headers))
  merged.set('content-type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(data ?? null), { status, headers: merged })
}

/** A redirect response. */
function redirectResponse(redirect: Redirect, headers: Headers = new Headers()): Response {
  const merged = withSecurityHeaders(mergeHeaders(new Headers(), headers))
  merged.set('location', redirect.url)
  return new Response(null, { status: redirect.status, headers: merged })
}

/** The error body clients receive: a stable code, a message and any validation issues. */
export function errorResponse(error: AuthwardError, headers: Headers = new Headers()): Response {
  return jsonResponse(error.toJSON(), error.status, headers)
}

/**
 * {@link errorResponse} with the `error` and `error_description` of RFC 6749 added, for
 * OAuth routes, whose callers know nothing of Authward's codes.
 */
export function oauthErrorResponse(error: AuthwardError, headers?: Headers): Response {
  const busy = error.status === 429 || error.status === 503
  const name = busy
    ? 'temporarily_unavailable'
    : error.status >= 500
      ? 'server_error'
      : 'invalid_request'
  const body = { error: name, error_description: error.message, ...error.toJSON() }
  return jsonResponse(body, error.status, headers)
}

/** Wraps an unknown thrown value. Internal details never reach the client. */
export function toAuthwardError(error: unknown): AuthwardError {
  if (isAuthwardError(error)) return error
  return new AuthwardError('INTERNAL_ERROR', { cause: error })
}

/** Turns an endpoint result into a response: a Response passes through, a redirect redirects, anything else is JSON. */
export function toResponse(result: unknown, headers: Headers): Response {
  if (result instanceof Response) {
    const merged = withSecurityHeaders(mergeHeaders(new Headers(result.headers), headers))
    return new Response(result.body, {
      status: result.status,
      statusText: result.statusText,
      headers: merged,
    })
  }
  if (isRedirect(result)) return redirectResponse(result, headers)
  return jsonResponse(result, 200, headers)
}
