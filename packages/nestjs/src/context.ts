import type { IncomingHttpHeaders } from 'node:http'
import { appendCookies, type CookieTarget } from '@authward/node'
import type { ExecutionContext } from '@nestjs/common'

/** The session and user a guarded request carries. */
export interface GuardedSession<S = unknown, U = unknown> {
  readonly session: S
  readonly user: U
}

/** What the guard reads and fills in: an HTTP request, or a WebSocket client. */
export interface Carrier {
  readonly headers?: IncomingHttpHeaders
  session?: unknown
  user?: unknown
}

/** A Fastify reply adds headers with `header`; Express and Node.js use `setHeader`. */
type Reply = Partial<CookieTarget> & {
  readonly headersSent?: boolean
  readonly sent?: boolean
  header?(name: string, value: readonly string[]): unknown
}

/** Where a call came from: who carries the headers, and where cookies can go. */
export interface CallSource {
  readonly carrier: Carrier | undefined
  readonly headers: IncomingHttpHeaders | undefined
  readonly reply?: Reply | undefined
}

interface GraphqlContext {
  readonly req?: Carrier
  readonly request?: Carrier
  readonly res?: Reply
  readonly reply?: Reply
}

interface Socket extends Carrier {
  /** Socket.IO keeps the headers of the opening request here. */
  readonly handshake?: { readonly headers?: IncomingHttpHeaders }
}

/**
 * Finds the request behind an HTTP handler, a GraphQL resolver or a WebSocket gateway. Other
 * transports carry no cookies, so nobody is signed in there.
 */
export function sourceOf(context: ExecutionContext): CallSource {
  switch (context.getType<string>()) {
    case 'http': {
      const http = context.switchToHttp()
      const carrier = http.getRequest<Carrier>()
      return { carrier, headers: carrier.headers, reply: http.getResponse<Reply>() }
    }
    case 'graphql': {
      // Resolver arguments are (root, args, context, info), and drivers put the request in context.
      const graphql = context.getArgByIndex<GraphqlContext | undefined>(2)
      const carrier = graphql?.req ?? graphql?.request
      return { carrier, headers: carrier?.headers, reply: graphql?.res ?? graphql?.reply }
    }
    case 'ws': {
      const carrier = context.switchToWs().getClient<Socket>()
      return { carrier, headers: carrier.handshake?.headers }
    }
    default:
      return { carrier: undefined, headers: undefined }
  }
}

/** True when cookies can still be added to the reply. */
export function canSetCookies(reply: Reply | undefined): boolean {
  if (!reply || reply.headersSent || reply.sent) return false
  return typeof reply.setHeader === 'function' || typeof reply.header === 'function'
}

/** Adds cookies to an Express response or a Fastify reply, keeping the ones set before. */
export function sendCookies(reply: Reply | undefined, cookies: readonly string[]): void {
  if (!reply || cookies.length === 0) return
  if (reply.setHeader && reply.getHeader) appendCookies(reply as CookieTarget, cookies)
  else reply.header?.('set-cookie', cookies)
}
