import { AuthwardError } from '../domain/errors'
import type { RateLimiter } from '../rate-limit/limiter'
import type { AuthContext } from '../services/context'
import type { HookSet } from '../services/hook-runner'
import type { Instruments } from '../telemetry/instruments'
import { isNativeCall, nativeResponse } from './caller'
import { preflightResponse, withCors, withoutCookies } from './cors'
import type { AnyEndpoint, EndpointRecord } from './endpoint'
import { headersForError } from './error-headers'
import { runEndpoint } from './pipeline'
import { readTextLimited } from './read-limited'
import { parseBody, searchParamsToObject } from './request'
import { rememberRequestId, requestIdOf } from './request-id'
import { errorResponse, oauthErrorResponse, toAuthwardError, toResponse } from './response'
import { createRouter, type RouteMatch } from './router'

/** What the HTTP handler needs once Authward is ready. */
export interface HandlerDeps {
  readonly context: AuthContext
  readonly hooks: HookSet
  readonly limiter: RateLimiter
  readonly instruments: Instruments
}

const BODYLESS = new Set(['GET', 'HEAD'])

function stripBasePath(pathname: string, basePath: string): string | null {
  if (basePath === '') return pathname
  if (pathname === basePath) return '/'
  if (pathname.startsWith(`${basePath}/`)) return pathname.slice(basePath.length)
  return null
}

/**
 * Whether a person is looking at the answer in a browser tab, such as after an identity
 * provider's redirect or form post. They get the error page, not raw JSON.
 */
const opensPage = (request: Request, path: string): boolean =>
  path !== '/error' && request.headers.get('sec-fetch-mode') === 'navigate'

/**
 * Builds the Web-standard request handler. It works anywhere `Request` and `Response`
 * exist: Next.js, Hono, Workers, Bun, Deno, and Node.js through `@authward/node`.
 */
export function createHandler(
  endpoints: EndpointRecord,
  ready: () => Promise<HandlerDeps>,
): (request: Request) => Promise<Response> {
  const route = createRouter(endpoints)

  /** Adds the request id, and keeps cookies away from a native app's cookie jar. */
  const answer = (
    request: Request,
    deps: HandlerDeps | undefined,
    response: Response,
    id: string,
  ) =>
    tagged(
      deps && isNativeCall(request.headers, deps.context)
        ? nativeResponse(response, request, deps.context)
        : response,
      id,
    )

  return async (request) => {
    let deps: HandlerDeps | undefined
    let finish: ((status: number, errorCode?: string) => void) | undefined
    let requestId = ''
    let endpoint: AnyEndpoint | undefined
    const responseHeaders = new Headers()
    try {
      deps = await ready()
      requestId = requestIdOf(request.headers, requestIdHeader(deps))
      rememberRequestId(request, requestId)
      const url = new URL(request.url)
      const path = stripBasePath(url.pathname, deps.context.basePath)
      if (path === null) throw new AuthwardError('NOT_FOUND')
      const match = route(request.method, path)
      if (match.kind === 'not-found') throw new AuthwardError('NOT_FOUND')
      if (match.kind === 'method-not-allowed')
        return tagged(otherMethod(request.method, match), requestId)
      endpoint = match.endpoint
      finish = deps.instruments.startRequest(request.method, endpoint.path)
      const retryAfter = await deps.limiter.check(request, endpoint.path)
      if (retryAfter !== null) {
        const error = new AuthwardError('TOO_MANY_REQUESTS')
        finish(error.status, error.code)
        return tagged(limited(request, endpoint, error, retryAfter, deps), requestId)
      }
      const input = {
        body: await readBody(request, endpoint, deps),
        query: searchParamsToObject(url.searchParams),
        params: match.params,
        headers: endpoint.config.cors ? withoutCookies(request.headers) : request.headers,
        request,
        responseHeaders,
      }
      const output = await runEndpoint(endpoint, input, deps.context, deps.hooks)
      const result = toResponse(output.result, output.headers)
      const response = endpoint.config.cors ? withCors(result) : result
      finish(response.status)
      return answer(request, deps, response, requestId)
    } catch (error) {
      const authError = toAuthwardError(error)
      logFailure(deps, error, authError, { requestId, path: endpoint?.path ?? '' })
      finish?.(authError.status, authError.code)
      const headers = headersForError(request.headers, responseHeaders)
      return answer(request, deps, failure(endpoint, authError, headers), requestId)
    }
  }
}

async function readBody(
  request: Request,
  { config }: AnyEndpoint,
  { context }: HandlerDeps,
): Promise<unknown> {
  if (BODYLESS.has(request.method)) return undefined
  const { maxBodySize } = context.resolved
  if (!config.rawBody) return parseBody(request, maxBodySize)
  const text = await readTextLimited(request, maxBodySize)
  if (text === null) throw new AuthwardError('PAYLOAD_TOO_LARGE')
  return text
}

/** Answers a known path called with another method: a preflight, or 405. */
function otherMethod(
  method: string,
  match: Extract<RouteMatch, { kind: 'method-not-allowed' }>,
): Response {
  if (method === 'OPTIONS' && match.cors.length > 0) return preflightResponse(match.cors)
  const headers = new Headers({ allow: match.allowed.join(', ') })
  return errorResponse(new AuthwardError('METHOD_NOT_ALLOWED'), headers)
}

/** The answer over the rate limit: an error page for someone opening a link, or an error. */
function limited(
  request: Request,
  endpoint: AnyEndpoint,
  error: AuthwardError,
  retryAfter: number,
  { context }: HandlerDeps,
): Response {
  const headers = new Headers({ 'retry-after': String(retryAfter) })
  if (endpoint.config.cors || !opensPage(request, endpoint.path))
    return failure(endpoint, error, headers)
  const url = `${context.basePath}/error?error=too_many_requests`
  return toResponse({ kind: 'redirect', url, status: 303 }, headers)
}

/** An error in the shape this endpoint's callers read, open to other sites when it is. */
function failure(
  endpoint: AnyEndpoint | undefined,
  error: AuthwardError,
  headers?: Headers,
): Response {
  const response = endpoint?.config.oauthErrors
    ? oauthErrorResponse(error, headers)
    : errorResponse(error, headers)
  return endpoint?.config.cors ? withCors(response) : response
}

function logFailure(
  deps: HandlerDeps | undefined,
  error: unknown,
  authError: AuthwardError,
  where: { readonly requestId: string; readonly path: string },
): void {
  const logger = deps?.context.logger.child({ requestId: where.requestId })
  if (authError.status >= 500) logger?.error('Request failed', error)
  // Failed access checks are logged, so probing for other users' data shows up.
  if (authError.status === 403)
    logger?.warn('Access denied', { path: where.path, error: authError.code })
}

function requestIdHeader(deps: HandlerDeps): string | false {
  return deps.context.options.advanced?.requestIdHeader ?? 'x-request-id'
}

/** Echoes the request id so a user's report can be matched to server logs. */
function tagged(response: Response, requestId: string): Response {
  if (requestId === '' || response.headers.has('x-request-id')) return response
  try {
    response.headers.set('x-request-id', requestId)
    return response
  } catch {
    // A Response from fetch can have immutable headers. Leave it as it is.
    return response
  }
}
