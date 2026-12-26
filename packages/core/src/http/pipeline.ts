import { checkOrigin } from '../csrf/origin-check'
import type { AuthContext } from '../services/context'
import type { HookSet } from '../services/hook-runner'
import { runAfterHooks, runBeforeHooks } from '../services/hook-runner'
import type { HookContext } from '../services/hooks'
import { contextForCall } from '../services/request-context'
import { expireCookieCache } from '../session/cookie-cache'
import { validate } from '../validation/validate'
import { readCaller } from './caller'
import type { AnyEndpoint, EndpointContext, HttpMethod, Redirect, RedirectStatus } from './endpoint'

/** The raw input of one endpoint call, from HTTP or from `auth.api`. */
export interface CallInput {
  readonly body: unknown
  readonly query: unknown
  readonly params: Readonly<Record<string, string>>
  readonly headers: Headers
  readonly request: Request | undefined
  /** `false` when the call reads no cookie a browser adds by itself, so it can't be forged. */
  readonly ambient?: boolean
  /**
   * Collects the headers the call sets. The caller owns it, so headers set before an error
   * are not lost.
   */
  readonly responseHeaders: Headers
  /** True when the caller will drop `responseHeaders`, so nothing may depend on them. */
  readonly headersDiscarded?: boolean
}

/** What one endpoint call produced: its result and the headers it set. */
export interface CallOutput {
  readonly result: unknown
  readonly headers: Headers
}

/**
 * Runs one endpoint call the same way for HTTP and `auth.api`: the Origin check,
 * before hooks, validation, the handler, then after hooks. That is why both give the same result.
 */
export async function runEndpoint(
  endpoint: AnyEndpoint,
  call: CallInput,
  shared: AuthContext,
  hooks: HookSet,
): Promise<CallOutput> {
  const context = await contextForCall(shared, call)
  const method: HttpMethod = endpoint.config.method
  const input = await readCaller(call, context)
  const { skipOriginCheck, cors } = endpoint.config
  if (!skipOriginCheck && !cors && input.ambient !== false)
    checkOrigin({ method, headers: input.headers, request: input.request }, context)
  const hookContext = await runBeforeHooks(hooks, {
    path: endpoint.path,
    method,
    config: endpoint.config,
    body: input.body,
    query: input.query,
    headers: input.headers,
    request: input.request,
    context,
  } satisfies HookContext)

  const body = endpoint.config.body
    ? await validate(endpoint.config.body, hookContext.body, 'body')
    : undefined
  const query = endpoint.config.query
    ? // A server call may leave out a query whose fields are all optional.
      await validate(endpoint.config.query, hookContext.query ?? {}, 'query')
    : undefined
  const headers = input.responseHeaders

  const ctx: EndpointContext = {
    body,
    query,
    params: input.params,
    headers: input.headers,
    request: input.request,
    path: endpoint.path,
    method,
    context,
    headersDiscarded: input.headersDiscarded === true,
    setHeader(name, value) {
      if (name.toLowerCase() === 'set-cookie') headers.append(name, value)
      else headers.set(name, value)
    },
    redirect(url: string, status: RedirectStatus = 302): Redirect {
      return { kind: 'redirect', url, status }
    },
  }

  const result = await endpoint.run(ctx)
  // A GET marked blockImpersonation changes something too, such as an emailed link.
  if (method !== 'GET' || endpoint.config.blockImpersonation) expireCookieCache(ctx, headers)
  const final = await runAfterHooks(hooks, { ...hookContext, body, query }, result, headers)
  return { result: final, headers }
}
