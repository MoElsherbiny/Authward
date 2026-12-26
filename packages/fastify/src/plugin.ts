import { AuthwardError, isAuthwardError, setConnectionAddress } from '@authward/core'
import {
  assertAllowedMethod,
  basePathOf,
  bodyLimitOf,
  errorToResponse,
  fromNodeHeaders,
  type HasHandler,
  requestUrl,
  validateHost,
  writeBody,
} from '@authward/node'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'

/** Settings for {@link authwardFastify}. */
export interface AuthwardFastifyOptions {
  /** The Authward instance from `createAuth`. */
  readonly auth: HasHandler
  /** Where the auth routes live. Default `basePath` of the auth options, or `/api/auth`. */
  readonly basePath?: string
  /** The largest body read, in bytes. Default `advanced.maxBodySize`, else 1 MiB. */
  readonly maxBodySize?: number
}

const METHODS = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'] as const

function buildUrl(request: FastifyRequest): URL {
  const scheme: 'http' | 'https' = request.protocol === 'https' ? 'https' : 'http'
  const host = validateHost(request.headers.host ?? request.headers[':authority'], scheme)
  return requestUrl(request.url ?? '/', `${scheme}://${host}`)
}

/**
 * Turns a Fastify request into a Web `Request`. A body Fastify already parsed is written back
 * in the format it came in.
 */
export function toWebRequest(request: FastifyRequest, maxBodySize = 1_048_576): Request {
  const result = buildRequest(request, maxBodySize)
  // Always use the socket peer address, never request.ip which may come from X-Forwarded-For.
  setConnectionAddress(result, request.socket?.remoteAddress ?? request.raw?.socket?.remoteAddress)
  return result
}

function buildRequest(request: FastifyRequest, maxBodySize: number): Request {
  assertAllowedMethod(request.method)
  const url = buildUrl(request)
  const headers = fromNodeHeaders(request.headers)
  const init: RequestInit = { method: request.method, headers }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  if (hasBody && request.body !== undefined) {
    const { body, contentType } = writeBody(request.body, request.headers, maxBodySize)
    if (contentType !== undefined) {
      headers.set('content-type', contentType)
      headers.delete('content-length')
    }
    if (body !== undefined) init.body = body
  }
  try {
    return new Request(url, init)
  } catch {
    throw new AuthwardError('BAD_REQUEST', { message: 'Invalid request.' })
  }
}

/** Sends a Web `Response` through Fastify, keeping every `Set-Cookie`. */
export async function sendWebResponse(
  reply: FastifyReply,
  response: Response,
): Promise<FastifyReply> {
  reply.status(response.status)
  for (const [key, value] of response.headers) {
    if (key !== 'set-cookie') reply.header(key, value)
  }
  // Fastify adds to earlier cookies instead of replacing them.
  const cookies = response.headers.getSetCookie()
  if (cookies.length > 0) reply.header('set-cookie', cookies)
  return reply.send(Buffer.from(await response.arrayBuffer()))
}

function knownError(error: unknown): AuthwardError | undefined {
  if (isAuthwardError(error)) return error
  const tooLarge = (error as { code?: unknown } | null)?.code === 'FST_ERR_CTP_BODY_TOO_LARGE'
  return tooLarge ? new AuthwardError('PAYLOAD_TOO_LARGE') : undefined
}

/**
 * A Fastify plugin that serves every Authward route. It reads bodies itself, so forms (Apple
 * sign-in, SAML, OAuth tokens) and SCIM requests work without a content-type parser. Your own
 * routes keep the parsers you set.
 * @example
 * await app.register(authwardFastify, { auth })
 */
export const authwardFastify: FastifyPluginAsync<AuthwardFastifyOptions> = async (
  fastify,
  options,
) => {
  const { auth } = options
  const bodyLimit = bodyLimitOf(auth, options.maxBodySize)
  // Plugins get their own scope, so this changes nothing outside the auth routes.
  fastify.removeAllContentTypeParsers()
  fastify.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  )
  fastify.setErrorHandler(async (error, _request, reply) => {
    const known = knownError(error)
    if (!known) throw error
    return sendWebResponse(reply, errorToResponse(known))
  })
  fastify.route({
    method: [...METHODS],
    url: `${basePathOf(auth, options.basePath)}/*`,
    bodyLimit,
    handler: async (request, reply) =>
      sendWebResponse(reply, await auth.handler(toWebRequest(request, bodyLimit))),
  })
}
