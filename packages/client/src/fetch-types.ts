/** HTTP methods the client can send. */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * An error from the server, or a request that got no answer: `status` 0 with code
 * `NETWORK_ERROR`, or `ABORTED` when your `signal` stopped it.
 */
export interface ClientError {
  readonly status: number
  readonly code: string
  readonly message: string
  /** Seconds to wait before asking again, from the `Retry-After` header of a 429 answer. */
  readonly retryAfter?: number
  readonly issues?: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[]
}

/** Every client method resolves to data or an error. It never throws for HTTP errors. */
export type ClientResult<T> =
  { readonly data: T; readonly error: null } | { readonly data: null; readonly error: ClientError }

/** Per-call options. */
export interface FetchOptions {
  /** Extra request headers. */
  readonly headers?: HeadersInit
  /** Cancels the request. */
  readonly signal?: AbortSignal
  /** Overrides the HTTP method the client picked. */
  readonly method?: HttpMethod
  /** Extra query parameters. */
  readonly query?: Readonly<Record<string, string | number | boolean | undefined>>
}
