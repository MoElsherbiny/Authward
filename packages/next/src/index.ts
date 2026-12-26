/**
 * @authward/next: Next.js App Router integration. Route handlers, server session
 * reads, cookies in Server Actions and a cookie check for middleware.
 * @packageDocumentation
 */
export {
  type ActionCallOptions,
  type CookieStore,
  forwardCookies,
  type NextCookieOptions,
  parseSetCookie,
  withCookies,
} from './cookies'
export { type HasHandler, type NextRouteHandlers, toNextJsHandler } from './handler'
export { getSessionCookie, type SessionCookieOptions } from './middleware'
export { extendSession, getSession, type ServerSession } from './session'
