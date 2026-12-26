import type { HttpMethod } from './endpoint'

/** Lets any site read the answer, without cookies: browsers refuse `*` with credentials. */
const OPEN: Readonly<Record<string, string>> = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'www-authenticate, dpop-nonce, retry-after, x-request-id',
}

/** Adds the CORS headers of an endpoint marked `cors` to its answer, errors included. */
export function withCors(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(OPEN)) headers.set(name, value)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

/**
 * The answer to a browser's preflight. `authorization` is named because `*` does not cover it,
 * and the others for browsers that don't know the wildcard.
 */
export function preflightResponse(methods: readonly HttpMethod[]): Response {
  return withCors(
    new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-methods': methods.join(', '),
        'access-control-allow-headers':
          'authorization, content-type, dpop, mcp-protocol-version, *',
        'access-control-max-age': '600',
        vary: 'access-control-request-method, access-control-request-headers',
      },
    }),
  )
}

/** The headers without cookies, so an endpoint open to every site can't act on a session. */
export function withoutCookies(headers: Headers): Headers {
  const copy = new Headers(headers)
  copy.delete('cookie')
  return copy
}
