import type { ServerResponse } from 'node:http'
import { AuthwardError, isAuthwardError } from '@authward/core'
import { bodyLimitOf } from './body'
import { type NodeRequest, type NodeRequestOptions, toWebRequest } from './request'

/** Anything with a Web-standard handler, such as the result of `createAuth`. */
export interface HasHandler {
  readonly handler: (request: Request) => Promise<Response>
}

/** Without its trailing slashes. A loop, as `/\/+$/` takes quadratic time on long runs. */
function trimSlashes(value: string): string {
  let end = value.length
  while (value[end - 1] === '/') end--
  return value.slice(0, end)
}

/**
 * Where an adapter serves the auth routes, without a trailing slash: its own option, else
 * `basePath` of the auth options, else `/api/auth`.
 */
export function basePathOf(auth: object, basePath?: string): string {
  const { options } = auth as { options?: { basePath?: string } }
  return trimSlashes(basePath ?? options?.basePath ?? '/api/auth')
}

/** A handler for `node:http`, Express and Connect. */
export type NodeHandler = (request: NodeRequest, response: ServerResponse) => Promise<void>

const ERROR_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-type': 'application/json; charset=utf-8',
}

/** The response for a request that never reached the auth handler, such as one that is too large. */
export function errorToResponse(error: AuthwardError): Response {
  const headers = new Headers(ERROR_HEADERS)
  if (error.status === 413) headers.set('connection', 'close')
  return new Response(JSON.stringify(error.toJSON()), { status: error.status, headers })
}

/** Answers a request that failed before or while its response was written. Never throws. */
async function answerError(response: ServerResponse, error: unknown): Promise<void> {
  if (response.destroyed || response.writableEnded) return
  if (response.headersSent) {
    response.destroy()
    return
  }
  const known = isAuthwardError(error) ? error : new AuthwardError('INTERNAL_ERROR')
  try {
    await writeWebResponse(response, errorToResponse(known))
  } catch {
    response.destroy()
  }
}

/** The part of a Node.js response that cookies are added to. */
export type CookieTarget = Pick<ServerResponse, 'getHeader' | 'setHeader'>

/** Adds `Set-Cookie` lines to a Node.js response, keeping the ones set before. */
export function appendCookies(target: CookieTarget, cookies: readonly string[]): void {
  if (cookies.length === 0) return
  const earlier = target.getHeader('set-cookie')
  const kept = earlier === undefined ? [] : [earlier].flat().map(String)
  target.setHeader('set-cookie', [...kept, ...cookies])
}

/** Writes a Web `Response` to a Node.js response, keeping every `Set-Cookie`. */
export async function writeWebResponse(target: ServerResponse, response: Response): Promise<void> {
  target.statusCode = response.status
  for (const [key, value] of response.headers) {
    if (key !== 'set-cookie') target.setHeader(key, value)
  }
  appendCookies(target, response.headers.getSetCookie())
  target.end(Buffer.from(await response.arrayBuffer()))
}

/**
 * Turns an Authward instance into a Node.js handler.
 * @example
 * // Express: mount it before express.json(), or keep the parsed body. Both work.
 * app.all('/api/auth/*splat', toNodeHandler(auth))
 * // node:http
 * createServer(toNodeHandler(auth)).listen(3000)
 */
export function toNodeHandler(auth: HasHandler, options: NodeRequestOptions = {}): NodeHandler {
  const settings = { ...options, maxBodySize: bodyLimitOf(auth, options.maxBodySize) }
  return async (request, response) => {
    // node:http and Express 4 ignore the returned promise, so a rejection here would end the
    // whole process. Every failure becomes a response instead.
    try {
      await writeWebResponse(response, await auth.handler(await toWebRequest(request, settings)))
    } catch (error) {
      await answerError(response, error)
    }
  }
}
