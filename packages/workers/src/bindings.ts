/**
 * The parts of Cloudflare's binding types that Authward uses. The real types from
 * `@cloudflare/workers-types` fit these, so you can pass `env.DB` and friends as they are.
 */

/** A D1 database binding. */
export interface D1DatabaseLike {
  prepare(query: string): D1StatementLike
}

/** A prepared D1 statement. */
export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike
  all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>
}

/** What a D1 statement returns. */
export interface D1ResultLike<T> {
  readonly results?: T[]
  readonly meta?: { readonly changes?: number; readonly last_row_id?: number }
}

/** A Workers KV namespace binding. */
export interface KVNamespaceLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}

/** A Durable Object namespace binding. */
export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown
  get(id: never): DurableObjectStubLike
}

/** A Durable Object stub, used through `fetch`. */
export interface DurableObjectStubLike {
  fetch(input: string, init?: RequestInit): Promise<Response>
}

/** The storage of a Durable Object with a SQLite database. */
export interface DurableObjectStorageLike {
  readonly sql: {
    exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] }
  }
  getAlarm(): Promise<number | null>
  setAlarm(scheduledTime: number): Promise<void>
}

/** The state a Durable Object is constructed with. */
export interface DurableObjectStateLike {
  readonly storage: DurableObjectStorageLike
}
