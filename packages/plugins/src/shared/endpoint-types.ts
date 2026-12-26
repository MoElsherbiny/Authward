import type { Endpoint, StandardSchemaV1 } from '@authward/core'

/** Query values arrive as strings over HTTP and as numbers or dates from `auth.api`. */
export type Loose<T> = { readonly [K in keyof T]?: T[K] | string | undefined }

/** A `POST` endpoint with a body. */
export type Post<P extends string, B, R, ServerOnly extends boolean = false> = Endpoint<
  P,
  'POST',
  B extends undefined ? undefined : StandardSchemaV1<B>,
  undefined,
  R,
  ServerOnly
>

/** A `GET` endpoint with an optional query. */
export type Get<P extends string, Q, R, ServerOnly extends boolean = false> = Endpoint<
  P,
  'GET',
  undefined,
  Q extends undefined ? undefined : StandardSchemaV1<Loose<Q>, Q>,
  R,
  ServerOnly
>

/** What most changes return. */
export interface Status {
  readonly status: boolean
}

/** Equality conditions for the store. */
export const eq = (fields: Record<string, unknown>): { field: string; value: unknown }[] =>
  Object.entries(fields).map(([field, value]) => ({ field, value }))
