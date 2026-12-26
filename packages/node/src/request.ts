import type { IncomingMessage } from 'node:http'
import { AuthwardError, setConnectionAddress } from '@authward/core'
import { readBody, resolveMaxBodySize } from './body'
import { fromNodeHeaders, originOf } from './headers'

/** Node's request, plus the parsed `body` that Express, Nest and Fastify add. */
export type NodeRequest = IncomingMessage & {
  body?: unknown
  /** The exact bytes, when the framework keeps them. Used before `body`. */
  rawBody?: unknown
  originalUrl?: string
}

/** Settings for turning Node.js requests into Web requests. */
export interface NodeRequestOptions {
  /** Trust `X-Forwarded-Proto` from a proxy you run. Default `false`. */
  readonly trustProxy?: boolean
  /** The largest body read, in bytes. Default `advanced.maxBodySize`, else 1 MiB. */
  readonly maxBodySize?: number
}

function hasControlChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * The request URL on the validated origin. The request target never supplies a host: joining
 * text keeps `//evil.com/x` a path, and only the path of a full URL is used.
 */
export function requestUrl(target: string, base: string): URL {
  if (hasControlChar(target)) {
    throw new AuthwardError('BAD_REQUEST', { message: 'Invalid request URL.' })
  }
  const pathPart = target.split(/[?#]/, 1)[0] ?? ''
  if (pathPart.includes('\\')) {
    throw new AuthwardError('BAD_REQUEST', { message: 'Invalid request URL.' })
  }
  try {
    const expectedOrigin = new URL(base).origin
    let result: URL
    if (target.startsWith('/')) {
      result = new URL(base + target)
    } else {
      const { pathname, search } = new URL(target, base)
      result = new URL(base + pathname + search)
    }
    if (result.origin !== expectedOrigin) {
      throw new AuthwardError('BAD_REQUEST', { message: 'Invalid request URL.' })
    }
    return result
  } catch (error) {
    if (error instanceof AuthwardError) throw error
    throw new AuthwardError('BAD_REQUEST', { message: 'Invalid request URL.' })
  }
}

/** Methods the Web `Request` refuses to build. */
const FORBIDDEN_METHODS = new Set(['CONNECT', 'TRACE', 'TRACK'])

/** Rejects HTTP methods that Web `Request` refuses to build. */
export function assertAllowedMethod(method: string | undefined): void {
  if (FORBIDDEN_METHODS.has((method ?? '').toUpperCase())) {
    throw new AuthwardError('METHOD_NOT_ALLOWED')
  }
}

/** Turns a Node.js request into a Web `Request`. */
export async function toWebRequest(
  request: NodeRequest,
  options: NodeRequestOptions = {},
): Promise<Request> {
  const maxBodySize = resolveMaxBodySize(options.maxBodySize)
  assertAllowedMethod(request.method)
  const base = originOf(request, options.trustProxy === true)
  const url = requestUrl(request.originalUrl ?? request.url ?? '/', base)
  const { body, contentType } = await readBody(request, maxBodySize)
  const headers = fromNodeHeaders(request.headers)
  if (contentType !== undefined) {
    headers.set('content-type', contentType)
    // The body was written again, so its length may differ.
    headers.delete('content-length')
  }
  const result = new Request(url, {
    method: request.method ?? 'GET',
    headers,
    ...(body === undefined ? {} : { body }),
  })
  setConnectionAddress(result, request.socket?.remoteAddress)
  return result
}
