import type { EndpointConfig, HttpMethod, InputSchema } from '../http/endpoint'
import type { Row } from '../storage/adapter'
import type { DataStore } from '../storage/data-store'
import type { AuthContext } from './context'

/** What endpoint hooks see about the call. */
export interface HookContext {
  readonly path: string
  readonly method: HttpMethod
  /** How the endpoint was declared, with marks such as `stepUp` and `blockImpersonation`. */
  readonly config: EndpointConfig<HttpMethod, InputSchema, InputSchema, boolean>
  readonly body: unknown
  readonly query: unknown
  readonly headers: Headers
  readonly request: Request | undefined
  readonly context: AuthContext
}

/** Replacement input a before hook can return. */
export interface HookInputOverride {
  readonly body?: unknown
  readonly query?: unknown
}

/**
 * Runs before an endpoint, on its raw input. Throw `AuthwardError` to stop the request,
 * or return `{ body, query }` to replace the input before validation.
 */
export type BeforeHook = (
  ctx: HookContext,
) => HookInputOverride | undefined | Promise<HookInputOverride | undefined>

/** What after hooks see: the call, the endpoint's result and the response headers so far. */
export interface AfterHookContext extends HookContext {
  readonly result: unknown
  /** The headers the endpoint set, such as its `Set-Cookie` headers. Hooks may add to them. */
  readonly responseHeaders: Headers
}

/** Runs after an endpoint. Return a value to replace the result, or `undefined` to keep it. */
export type AfterHook = (ctx: AfterHookContext) => unknown

/** Endpoint hooks in the options. */
export interface EndpointHooks {
  readonly before?: BeforeHook
  readonly after?: AfterHook
}

/** What database hooks get besides the row. */
export interface WriteHookContext {
  /** Storage that joins the current transaction, when there is one. */
  readonly store: DataStore
}

/** Hooks for one kind of database write. */
export interface WriteHooks {
  /** Return changed data, or `false` to cancel the write. Runs inside the transaction, if any. */
  readonly before?: (
    data: Row,
    ctx: WriteHookContext,
  ) => Row | false | undefined | Promise<Row | false | undefined>
  /** Runs once the write is saved: after the commit, when it is part of a transaction. */
  readonly after?: (row: Row, ctx: WriteHookContext) => void | Promise<void>
}

/** Database hooks for one model. `delete.before` receives the row about to be deleted. */
export interface ModelHooks {
  readonly create?: WriteHooks
  readonly update?: WriteHooks
  readonly delete?: WriteHooks
}

/** Database hooks for every model, keyed by model name such as `user`. */
export type DatabaseHooks = Readonly<Partial<Record<string, ModelHooks>>>
