/**
 * @authward/node: Node.js integration. `toNodeHandler` for `node:http`, Express and
 * Connect, `getSession` for your own routes, and helpers to turn Node requests into Web
 * requests.
 * @packageDocumentation
 */
export { bodyLimitOf, type ReadBody, readBody, writeBody } from './body'
export {
  appendCookies,
  basePathOf,
  type CookieTarget,
  errorToResponse,
  type HasHandler,
  type NodeHandler,
  toNodeHandler,
  writeWebResponse,
} from './handler'
export { fromNodeHeaders, validateHost } from './headers'
export {
  assertAllowedMethod,
  type NodeRequest,
  type NodeRequestOptions,
  requestUrl,
  toWebRequest,
} from './request'
export { getSession, type ServerSession } from './session'
