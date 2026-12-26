import type { AuthContext } from '../services/context'
import type { InferOutput, StandardSchemaV1 } from '../validation/standard-schema'

/** HTTP methods endpoints can use. */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** A body or query schema, or none. */
export type InputSchema = StandardSchemaV1 | undefined

/** How an endpoint is called. */
export interface EndpointConfig<
  M extends HttpMethod = HttpMethod,
  B extends InputSchema = InputSchema,
  Q extends InputSchema = InputSchema,
  ServerOnly extends boolean = false,
> {
  readonly method: M
  /** Validates the request body. JSON and URL-encoded forms are accepted. */
  readonly body?: B
  /** Validates the query string. */
  readonly query?: Q
  /** When true, the endpoint exists on `auth.api` only, never over HTTP. */
  readonly serverOnly?: ServerOnly
  /**
   * Skips the Origin check. Only for endpoints that another site posts to by design and
   * that change nothing themselves, such as the form-post OAuth callback.
   */
  readonly skipOriginCheck?: boolean
  /**
   * Opens the endpoint to browser apps on any other site, as OAuth token and discovery routes
   * need: it skips the Origin check, answers preflights, and sends
   * `Access-Control-Allow-Origin: *`. Cookies are taken off the request first, so it can
   * never act on the visitor's session.
   */
  readonly cors?: boolean
  /**
   * Hands the request body to the endpoint as the exact text that arrived, whatever its content
   * type, so a webhook's signature over those bytes can be checked. The size limit still applies.
   */
  readonly rawBody?: boolean
  /** Adds the `error` and `error_description` OAuth clients read to every thrown error. */
  readonly oauthErrors?: boolean
  /**
   * Adds a way into the account, weakens one, or hands out lasting access. With
   * `twoFactor({ stepUp: true })` it needs a recent second-factor check.
   */
  readonly stepUp?: boolean
  /**
   * An admin impersonating a user may never call this. Set it on a `GET` that changes something,
   * such as an emailed link or a sign-in callback, or that hands out all of a user's data; and on
   * any other method that grants access, so `impersonationAllowedPaths` can't open it. Every
   * method but `GET` is refused to them unless it is opened.
   */
  readonly blockImpersonation?: boolean
  /**
   * An admin impersonating a user may call this although it isn't a `GET`: it changes nothing
   * of the user's, such as a permission check sent as a `POST`.
   */
  readonly allowImpersonation?: boolean
}

/** Status codes a redirect can use. */
export type RedirectStatus = 301 | 302 | 303 | 307 | 308

/** What `ctx.redirect()` returns. The handler turns it into a redirect response. */
export interface Redirect {
  readonly kind: 'redirect'
  readonly url: string
  readonly status: RedirectStatus
}

/** Everything an endpoint handler receives. */
export interface EndpointContext<B = unknown, Q = unknown> {
  /** The validated body, or `undefined` when the endpoint has no body schema. */
  readonly body: B
  /** The validated query, or `undefined` when the endpoint has no query schema. */
  readonly query: Q
  /** Path parameters, for example `{ provider: 'github' }` for `/callback/:provider`. */
  readonly params: Readonly<Record<string, string>>
  readonly headers: Headers
  /** The HTTP request, or `undefined` when called through `auth.api` without one. */
  readonly request: Request | undefined
  readonly path: string
  readonly method: HttpMethod
  readonly context: AuthContext
  /**
   * True for an `auth.api` call that returns only its result, so no header or cookie set here
   * reaches the client. Sessions are not extended then: the browser would keep the old expiry.
   */
  readonly headersDiscarded?: boolean
  /** Sets a response header. `Set-Cookie` headers are appended, not replaced. */
  setHeader(name: string, value: string): void
  /** Returns a redirect for the handler to send. */
  redirect(url: string, status?: RedirectStatus): Redirect
}

/** A typed endpoint: a path, how it is called and what it does. */
export interface Endpoint<
  P extends string = string,
  M extends HttpMethod = HttpMethod,
  B extends InputSchema = InputSchema,
  Q extends InputSchema = InputSchema,
  R = unknown,
  ServerOnly extends boolean = false,
> {
  readonly path: P
  readonly config: EndpointConfig<M, B, Q, ServerOnly>
  run(ctx: EndpointContext<InferOutput<B>, InferOutput<Q>>): Promise<R>
}

/** Any endpoint, whether exposed over HTTP or server-only. */
export type AnyEndpoint = Endpoint<string, HttpMethod, InputSchema, InputSchema, unknown, boolean>

/** A record of endpoints keyed by their `auth.api` name. */
export type EndpointRecord = Readonly<Record<string, AnyEndpoint>>

/**
 * Creates an endpoint. The same endpoint answers over HTTP through `auth.handler`
 * and on the server through `auth.api`.
 * @example
 * const hello = createEndpoint('/hello', { method: 'POST', body: z.object({ name: z.string() }) },
 *   (ctx) => ({ greeting: `Hello ${ctx.body.name}` }))
 */
export function createEndpoint<
  P extends string,
  M extends HttpMethod,
  R,
  B extends InputSchema = undefined,
  Q extends InputSchema = undefined,
  ServerOnly extends boolean = false,
>(
  path: P,
  config: EndpointConfig<M, B, Q, ServerOnly>,
  handler: (ctx: EndpointContext<InferOutput<B>, InferOutput<Q>>) => R | Promise<R>,
): Endpoint<P, M, B, Q, Awaited<R>, ServerOnly> {
  if (!path.startsWith('/')) throw new TypeError(`Endpoint path "${path}" must start with "/".`)
  const run = async (ctx: EndpointContext<InferOutput<B>, InferOutput<Q>>): Promise<Awaited<R>> => {
    const result: Awaited<R> = await handler(ctx)
    return result
  }
  return { path, config, run }
}

/** True when an endpoint result is a redirect. */
export function isRedirect(value: unknown): value is Redirect {
  return (
    typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'redirect'
  )
}
