import { AuthwardError } from '../domain/errors'
import type { ApiCallOptions } from './api-types'
import { type AnyEndpoint, type EndpointRecord, isRedirect } from './endpoint'
import { headersForError } from './error-headers'
import type { HandlerDeps } from './handler'
import { type CallInput, runEndpoint } from './pipeline'
import { errorResponse, toAuthwardError, toResponse } from './response'

interface RawApiInput extends ApiCallOptions {
  readonly body?: unknown
  readonly query?: unknown
  readonly asResponse?: boolean
  readonly returnHeaders?: boolean
}

type RawApi = Record<string, (input?: RawApiInput) => Promise<unknown>>

function toCallInput(input: RawApiInput, responseHeaders: Headers): CallInput {
  return {
    body: input.body,
    query: input.query,
    params: input.params ?? {},
    headers: new Headers(input.headers ?? input.request?.headers),
    request: input.request,
    responseHeaders,
    headersDiscarded: !input.asResponse && !input.returnHeaders,
  }
}

/** Counts a call that asked for it. Adds `retry-after` and throws when it is over the limit. */
async function checkRateLimit(deps: HandlerDeps, path: string, call: CallInput): Promise<void> {
  // The limiter only reads the client's IP from the headers; the URL is never used.
  const request = new Request('http://auth.api', { headers: call.headers })
  const retryAfter = await deps.limiter.check(request, path)
  if (retryAfter === null) return
  call.responseHeaders.set('retry-after', String(retryAfter))
  throw new AuthwardError('TOO_MANY_REQUESTS')
}

function statusOf(result: unknown): number {
  return result instanceof Response || isRedirect(result) ? result.status : 200
}

function logFailure(
  deps: HandlerDeps | undefined,
  name: string,
  path: string,
  error: unknown,
  authError: AuthwardError,
): void {
  if (authError.status >= 500) deps?.context.logger.error(`auth.api.${name} failed`, error)
  if (authError.status === 403)
    deps?.context.logger.warn('Access denied', { path, error: authError.code })
}

function errorHeaders(call: CallInput): Headers {
  const headers = headersForError(call.headers, call.responseHeaders)
  const retryAfter = call.responseHeaders.get('retry-after')
  if (retryAfter) headers.set('retry-after', retryAfter)
  return headers
}

function createMethod(name: string, endpoint: AnyEndpoint, ready: () => Promise<HandlerDeps>) {
  return async (input: RawApiInput = {}): Promise<unknown> => {
    let deps: HandlerDeps | undefined
    let finish: ((status: number, errorCode?: string) => void) | undefined
    const call = toCallInput(input, new Headers())
    try {
      deps = await ready()
      finish = deps.instruments.startRequest(endpoint.config.method, endpoint.path)
      if (input.rateLimit) await checkRateLimit(deps, endpoint.path, call)
      const output = await runEndpoint(endpoint, call, deps.context, deps.hooks)
      if (input.asResponse) {
        const response = toResponse(output.result, output.headers)
        finish(response.status)
        return response
      }
      finish(statusOf(output.result))
      return input.returnHeaders ? { data: output.result, headers: output.headers } : output.result
    } catch (error) {
      const authError = toAuthwardError(error)
      logFailure(deps, name, endpoint.path, error, authError)
      finish?.(authError.status, authError.code)
      if (input.asResponse) return errorResponse(authError, errorHeaders(call))
      throw authError
    }
  }
}

/**
 * Builds `auth.api`: every endpoint as a typed server function. Calls run through the
 * same pipeline as HTTP, so results match. Errors are thrown as `AuthwardError`,
 * or returned as an error `Response` when `asResponse` is true.
 */
export function createApi(endpoints: EndpointRecord, ready: () => Promise<HandlerDeps>): RawApi {
  const api: RawApi = {}
  for (const [name, endpoint] of Object.entries(endpoints))
    api[name] = createMethod(name, endpoint, ready)
  return api
}
