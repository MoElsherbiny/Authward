/** Anything with a Web-standard handler, such as the result of `createAuth`. */
export interface HasHandler {
  readonly handler: (request: Request) => Promise<Response>
}

/** Route handlers for every method Authward serves. */
export interface NextRouteHandlers {
  readonly GET: (request: Request) => Promise<Response>
  readonly POST: (request: Request) => Promise<Response>
  readonly PATCH: (request: Request) => Promise<Response>
  readonly PUT: (request: Request) => Promise<Response>
  readonly DELETE: (request: Request) => Promise<Response>
  /** Preflights of browser apps on other sites, for the OAuth routes that allow them. */
  readonly OPTIONS: (request: Request) => Promise<Response>
}

/**
 * Turns an Authward instance into App Router route handlers.
 * @example
 * // app/api/auth/[...all]/route.ts
 * export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = toNextJsHandler(auth)
 */
export function toNextJsHandler(auth: HasHandler | HasHandler['handler']): NextRouteHandlers {
  const handler = typeof auth === 'function' ? auth : auth.handler
  const route = (request: Request): Promise<Response> => handler(request)
  return { GET: route, POST: route, PATCH: route, PUT: route, DELETE: route, OPTIONS: route }
}
