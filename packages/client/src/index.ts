/**
 * @authward/client: the typed client for browsers and apps. Framework bindings live
 * in `@authward/client/react`, `/vue`, `/svelte` and `/solid`.
 * @packageDocumentation
 */
export {
  type AuthClient,
  type AuthClientBase,
  type AuthClientOptions,
  type ClientPlugin,
  createAuthClient,
} from './create-client'
export type { ClientError, ClientResult, FetchOptions, HttpMethod } from './fetch-types'
export type { Fetcher, FetchRequest } from './fetcher'
export type {
  CamelCase,
  ClientInput,
  ClientMethod,
  InferClientMethods,
  ServerEndpoints,
  SessionOf,
} from './path-types'
export type { SessionChange, SessionState, SessionStore } from './session-store'
export { createStore, type Store } from './store'
