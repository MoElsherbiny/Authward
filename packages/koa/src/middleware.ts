import { isAuthwardError, readSession } from '@authward/core'
import {
  basePathOf,
  bodyLimitOf,
  errorToResponse,
  fromNodeHeaders,
  type NodeRequest,
  type NodeRequestOptions,
  toWebRequest,
} from '@authward/node'
import type { Context, Middleware, Next } from 'koa'

/** Anything with a Web-standard handler and an API, such as the result of `createAuth`. */
export interface HasHandler {
  readonly handler: (request: Request) => Promise<Response>
  readonly api: object
}

/** Settings for {@link authMiddleware}. */
export interface KoaAuthOptions {
  /** Where the auth routes live. Default `basePath` of the auth options, or `/api/auth`. */
  readonly basePath?: string
  /** Trust `X-Forwarded-Proto` from a proxy you run. Default: Koa's own `app.proxy`. */
  readonly trustProxy?: boolean
  /** The largest body read, in bytes. Default `advanced.maxBodySize`, else 1 MiB. */
  readonly maxBodySize?: number
}

/** What {@link sessionMiddleware} puts on `ctx.state`. */
export interface AuthState<U = unknown, S = unknown> {
  user: U | null
  session: S | null
}

/**
 * Adds cookies after the ones already set. Not `ctx.append`: in Koa 2.0 it reads
 * `res._headers`, which newer Node.js versions removed, and so replaces earlier cookies.
 */
function appendCookies(ctx: Context, cookies: readonly string[]): void {
  if (cookies.length > 0) ctx.res.appendHeader('set-cookie', cookies)
}

async function writeResponse(ctx: Context, response: Response): Promise<void> {
  const body = Buffer.from(await response.arrayBuffer())
  ctx.body = body.length > 0 ? body : null
  ctx.status = response.status
  for (const [key, value] of response.headers) {
    if (key !== 'set-cookie' && key !== 'content-length') ctx.set(key, value)
  }
  appendCookies(ctx, response.headers.getSetCookie())
}

function readRequest(ctx: Context, options: NodeRequestOptions): Promise<Request> {
  const request = ctx.req as NodeRequest
  const koaRequest = ctx.request as { body?: unknown; rawBody?: unknown }
  // Keep raw webhook bytes when a Koa body parser stored them next to the parsed body.
  if (request.rawBody === undefined && koaRequest.rawBody !== undefined) {
    request.rawBody = koaRequest.rawBody
  }
  // A body parser already read the stream. Hand its value on.
  if (request.body === undefined && koaRequest.body !== undefined) {
    request.body = koaRequest.body
  }
  request.originalUrl ??= ctx.originalUrl
  return toWebRequest(request, options)
}

/**
 * Serves every Authward route under `basePath` and passes other requests on.
 * @example
 * app.use(authMiddleware(auth))
 */
export function authMiddleware(auth: HasHandler, options: KoaAuthOptions = {}): Middleware {
  const basePath = basePathOf(auth, options.basePath)
  const maxBodySize = bodyLimitOf(auth, options.maxBodySize)
  return async (ctx: Context, next: Next) => {
    if (ctx.path !== basePath && !ctx.path.startsWith(`${basePath}/`)) return next()
    const trustProxy = options.trustProxy ?? ctx.app.proxy
    let response: Response
    try {
      response = await auth.handler(await readRequest(ctx, { trustProxy, maxBodySize }))
    } catch (error) {
      if (!isAuthwardError(error)) throw error
      response = errorToResponse(error)
    }
    await writeResponse(ctx, response)
  }
}

/**
 * Reads the session once per request and puts `user` and `session` on `ctx.state`, as
 * `null` when signed out. A session in use is extended, and its new cookie is sent.
 * @example
 * router.use(sessionMiddleware(auth))
 */
export function sessionMiddleware(auth: HasHandler): Middleware {
  return async (ctx: Context, next: Next) => {
    const { data, cookies } = await readSession(auth, fromNodeHeaders(ctx.req.headers))
    ctx.state.user = data?.user ?? null
    ctx.state.session = data?.session ?? null
    appendCookies(ctx, cookies)
    await next()
  }
}

/** Answers 401 unless {@link sessionMiddleware} found a signed-in user. */
export function requireSession(): Middleware {
  return async (ctx: Context, next: Next) => {
    if (!ctx.state.user) {
      ctx.status = 401
      ctx.body = { code: 'UNAUTHORIZED', message: 'Sign in first.' }
      return
    }
    await next()
  }
}
