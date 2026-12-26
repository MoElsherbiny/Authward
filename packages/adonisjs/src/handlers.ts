import type { HttpContext } from '@adonisjs/core/http'
import { AuthwardError, isAuthwardError, readSession, setConnectionAddress } from '@authward/core'
import {
  assertAllowedMethod,
  bodyLimitOf,
  errorToResponse,
  fromNodeHeaders,
  type ReadBody,
  readBody,
  requestUrl,
  validateHost,
  writeBody,
} from '@authward/node'

/** Anything with a Web-standard handler and an API, such as the result of `createAuth`. */
export interface HasHandler {
  readonly handler: (request: Request) => Promise<Response>
  readonly api: object
}

/** Settings for {@link authHandler}. */
export interface AuthHandlerOptions {
  /** The largest body read, in bytes. Default `advanced.maxBodySize`, else 1 MiB. */
  readonly maxBodySize?: number
}

/** What {@link sessionMiddleware} puts on `ctx.authward`. */
export interface AuthContext<U = unknown, S = unknown> {
  readonly user: U | null
  readonly session: S | null
}

declare module '@adonisjs/core/http' {
  interface HttpContext {
    /** Set by `sessionMiddleware` from `@authward/adonisjs`. */
    authward?: AuthContext
  }
}

type NextFn = () => Promise<unknown>
async function readRequestBody(ctx: HttpContext, maxBodySize: number): Promise<ReadBody> {
  // Adonis's body parser keeps the raw text it read. Otherwise the stream is still there.
  const raw = ctx.request.raw()
  const headers = ctx.request.headers()
  return raw === null
    ? readBody(ctx.request.request, maxBodySize)
    : writeBody(raw, headers, maxBodySize)
}

async function toWebRequest(ctx: HttpContext, maxBodySize: number): Promise<Request> {
  const method = ctx.request.method()
  assertAllowedMethod(method)
  const rawHeaders = ctx.request.headers()
  const scheme: 'http' | 'https' = ctx.request.protocol() === 'https' ? 'https' : 'http'
  const host = validateHost(
    rawHeaders.host ?? rawHeaders[':authority'] ?? ctx.request.header('host'),
    scheme,
  )
  const url = requestUrl(ctx.request.request?.url ?? ctx.request.url(true), `${scheme}://${host}`)
  let body: BodyInit | undefined
  let contentType: string | undefined
  if (method !== 'GET' && method !== 'HEAD') {
    try {
      const read = await readRequestBody(ctx, maxBodySize)
      body = read.body
      contentType = read.contentType
    } catch (error) {
      if (isAuthwardError(error)) throw error
      throw new AuthwardError('BAD_REQUEST', { message: 'Invalid request body.' })
    }
  }
  const headers = fromNodeHeaders(rawHeaders)
  if (contentType !== undefined) {
    headers.set('content-type', contentType)
    headers.delete('content-length')
  }
  let result: Request
  try {
    result = new Request(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
    })
  } catch {
    throw new AuthwardError('BAD_REQUEST', { message: 'Invalid request.' })
  }
  setConnectionAddress(result, ctx.request.request?.socket?.remoteAddress)
  return result
}

async function writeResponse(ctx: HttpContext, response: Response): Promise<void> {
  ctx.response.status(response.status)
  for (const [key, value] of response.headers) {
    if (key !== 'set-cookie' && key !== 'content-length') ctx.response.header(key, value)
  }
  const cookies = response.headers.getSetCookie()
  if (cookies.length > 0) ctx.response.append('set-cookie', cookies)
  const body = Buffer.from(await response.arrayBuffer())
  ctx.response.send(body.length > 0 ? body : null)
}

/**
 * A route handler that serves every Authward route. Adonis works out the URL and
 * protocol, so its `trustProxy` setting applies.
 * @example
 * router.any('/api/auth/*', authHandler(auth))
 */
export function authHandler(
  auth: HasHandler,
  options: AuthHandlerOptions = {},
): (ctx: HttpContext) => Promise<void> {
  const maxBodySize = bodyLimitOf(auth, options.maxBodySize)
  return async (ctx) => {
    let webRequest: Request
    try {
      webRequest = await toWebRequest(ctx, maxBodySize)
    } catch (error) {
      if (isAuthwardError(error)) {
        await writeResponse(ctx, errorToResponse(error))
        return
      }
      throw error
    }
    await writeResponse(ctx, await auth.handler(webRequest))
  }
}

/**
 * Reads the session once per request and puts it on `ctx.authward`, with `null`
 * values when signed out. A session in use is extended, and its new cookie is sent.
 * @example
 * router.get('/me', ({ authward }) => authward?.user).use(sessionMiddleware(auth))
 */
export function sessionMiddleware(
  auth: HasHandler,
): (ctx: HttpContext, next: NextFn) => Promise<void> {
  return async (ctx, next) => {
    const { data, cookies } = await readSession(auth, fromNodeHeaders(ctx.request.headers()))
    ctx.authward = { user: data?.user ?? null, session: data?.session ?? null }
    if (cookies.length > 0) ctx.response.append('set-cookie', [...cookies])
    await next()
  }
}

/**
 * Answers 401 unless {@link sessionMiddleware} found a signed-in user. Add it after
 * `sessionMiddleware`.
 * @example
 * router.get('/me', handler).use([sessionMiddleware(auth), requireSession()])
 */
export function requireSession(): (ctx: HttpContext, next: NextFn) => Promise<void> {
  return async (ctx, next) => {
    if (!ctx.authward?.user) {
      ctx.response.status(401).send({ code: 'UNAUTHORIZED', message: 'Sign in first.' })
      return
    }
    await next()
  }
}
