import type {
  Auth,
  AuthEndpoints,
  Endpoint,
  EndpointResult,
  InferInput,
  StandardSchemaV1,
} from '@authward/core'
import type { ClientResult, FetchOptions } from './fetch-types'

/** `sign-in` becomes `signIn`. */
export type CamelCase<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}${Capitalize<CamelCase<Tail>>}`
  : S

/** The argument a client method takes: the body for POST, `{ query }` for GET. */
export type ClientInput<E> =
  E extends Endpoint<string, infer M, infer B, infer Q, unknown, boolean>
    ? M extends 'GET'
      ? Q extends StandardSchemaV1
        ? OptionalWhenEmpty<{ readonly query: InferInput<Q> }, InferInput<Q>>
        : undefined
      : B extends StandardSchemaV1
        ? OptionalWhenEmpty<InferInput<B>, InferInput<B>>
        : undefined
    : never

// When every field is optional, the whole argument is optional too.
type OptionalWhenEmpty<T, Fields> = Record<never, never> extends Fields ? T | undefined : T

/** One client method, such as `authClient.signIn.email`. */
export type ClientMethod<E> =
  undefined extends ClientInput<E>
    ? (input?: ClientInput<E>, options?: FetchOptions) => Promise<ClientResult<EndpointResult<E>>>
    : (input: ClientInput<E>, options?: FetchOptions) => Promise<ClientResult<EndpointResult<E>>>

type PathToObject<P extends string, V> = P extends `/${infer Segment}/${infer Rest}`
  ? { readonly [K in CamelCase<Segment>]: PathToObject<`/${Rest}`, V> }
  : P extends `/${infer Segment}`
    ? { readonly [K in CamelCase<Segment>]: V }
    : never

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never

type IsServerOnly<E> = E extends { readonly config: { readonly serverOnly?: infer S } }
  ? [Exclude<S, undefined>] extends [true]
    ? [true] extends [Exclude<S, undefined>]
      ? true
      : false
    : false
  : false

// Paths with parameters, such as `/reset-password/:token`, are pages a link opens.
// Server-only endpoints exist on `auth.api` only, never over HTTP.
// Both stay off the client.
type ClientPaths<E> = {
  [K in keyof E]: IsServerOnly<E[K]> extends true
    ? never
    : E[K] extends { readonly path: infer P extends string }
      ? P extends `${string}:${string}`
        ? never
        : PathToObject<P, ClientMethod<E[K]>>
      : never
}[keyof E]

/** Every client method for a set of endpoints, nested by path. */
export type InferClientMethods<E> = UnionToIntersection<ClientPaths<E>>

/** The server instance's endpoints, read from `typeof auth`. */
export type ServerEndpoints<A> = A extends Auth<infer O> ? AuthEndpoints<O> : never

/** What `getSession` returns on the server, after JSON. */
export type SessionOf<A> = EndpointResult<ServerEndpoints<A>['getSession']>
