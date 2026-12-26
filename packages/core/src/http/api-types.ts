import type { InferInput, StandardSchemaV1 } from '../validation/standard-schema'
import type { Endpoint, EndpointRecord, HttpMethod, InputSchema } from './endpoint'

type BodyInput<B> = B extends StandardSchemaV1
  ? { readonly body: InferInput<B> }
  : { readonly body?: undefined }
// A query whose fields are all optional, such as getSession's, can be left out.
type QueryInput<Q> = Q extends StandardSchemaV1
  ? Record<never, never> extends InferInput<Q>
    ? { readonly query?: InferInput<Q> }
    : { readonly query: InferInput<Q> }
  : { readonly query?: undefined }

/** Options every `auth.api` call accepts. */
export interface ApiCallOptions {
  /** Request headers, for example the incoming cookie header. */
  readonly headers?: HeadersInit
  /** The incoming request, when there is one. Its headers are used if `headers` is missing. */
  readonly request?: Request
  /** Path parameters for endpoints such as `/callback/:provider`. */
  readonly params?: Readonly<Record<string, string>>
  /**
   * Count this call against the same per-IP limits as the HTTP route. Set it wherever visitors
   * can trigger the call, such as a sign-in form's server action. It needs `headers` or
   * `request`, which carry the client's IP. Default `false`.
   */
  readonly rateLimit?: boolean
}

/** What a call made with `returnHeaders: true` resolves to. */
export interface ApiResultWithHeaders<T> {
  /** What the endpoint returned. */
  readonly data: T
  /** The headers it set. Send every `Set-Cookie` line on to the browser. */
  readonly headers: Headers
}

/** The input an `auth.api` method takes for an endpoint. */
export type ApiInput<E> =
  E extends Endpoint<string, HttpMethod, infer B, infer Q, unknown, boolean>
    ? BodyInput<B> &
        QueryInput<Q> &
        ApiCallOptions & {
          readonly asResponse?: false
          readonly returnHeaders?: false
        }
    : never

/** What an endpoint resolves to. */
export type EndpointResult<E> =
  E extends Endpoint<string, HttpMethod, InputSchema, InputSchema, infer R, boolean> ? R : never

type NeedsInput<E> =
  E extends Endpoint<string, HttpMethod, infer B, infer Q, unknown, boolean>
    ? B extends StandardSchemaV1
      ? true
      : Q extends StandardSchemaV1
        ? Record<never, never> extends InferInput<Q>
          ? false
          : true
        : false
    : false

type PlainInput<E> = Omit<ApiInput<E>, 'asResponse' | 'returnHeaders'>
type AsResponse<E> = PlainInput<E> & { readonly asResponse: true; readonly returnHeaders?: false }
type WithHeaders<E> = PlainInput<E> & { readonly returnHeaders: true; readonly asResponse?: false }

/**
 * One `auth.api` method. Pass `asResponse: true` to get the HTTP `Response`, or
 * `returnHeaders: true` to get `{ data, headers }`. Without either, cookies are dropped and
 * sessions are not extended.
 */
export type ApiMethod<E> =
  NeedsInput<E> extends true
    ? {
        (input: AsResponse<E>): Promise<Response>
        (input: WithHeaders<E>): Promise<ApiResultWithHeaders<EndpointResult<E>>>
        (input: ApiInput<E>): Promise<EndpointResult<E>>
      }
    : {
        (input: AsResponse<E>): Promise<Response>
        (input: WithHeaders<E>): Promise<ApiResultWithHeaders<EndpointResult<E>>>
        (input?: ApiInput<E>): Promise<EndpointResult<E>>
      }

/** The typed server API for a set of endpoints. */
export type InferApi<E extends EndpointRecord> = { readonly [K in keyof E]: ApiMethod<E[K]> }
