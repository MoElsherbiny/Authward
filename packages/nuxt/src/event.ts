/** A Node.js response, as h3 1 exposes it on `event.node.res`. */
export interface NodeResponseLike {
  getHeader(name: string): number | string | string[] | undefined
  setHeader(name: string, value: string | string[]): unknown
  readonly headersSent?: boolean
}

/**
 * The parts of an h3 event this package reads. h3 2 (Nuxt 5) gives a Web `Request` on
 * `event.req`; h3 1 (Nuxt 3 and 4) gives `event.headers`, `event.path` and Node's
 * `event.node`, or `event.web.request` on Web runtimes.
 */
export interface NuxtEvent {
  readonly req?: unknown
  readonly res?: unknown
  readonly web?: { readonly request?: Request | undefined } | undefined
  readonly node?: { readonly req: unknown; readonly res?: unknown } | undefined
  readonly headers?: Headers
  readonly path?: string
  readonly url?: URL
  readonly context: object
}

const isRequest = (value: unknown): value is Request => value instanceof Request

/** The request's headers on either h3 version. */
export function headersOf(event: NuxtEvent): Headers {
  if (isRequest(event.req)) return event.req.headers
  if (event.headers instanceof Headers) return event.headers
  if (isRequest(event.web?.request)) return event.web.request.headers
  return new Headers()
}

function safePathname(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '') return '/'
  try {
    if (trimmed.startsWith('/')) return new URL(`http://h3.local${trimmed}`).pathname
    if (trimmed.startsWith('\\')) return new URL(`http://h3.local/${trimmed}`).pathname
    return new URL(trimmed, 'http://h3.local').pathname
  } catch {
    return '/'
  }
}

/** The request's path, without the query, on either h3 version. */
export function pathOf(event: NuxtEvent): string {
  if (event.url instanceof URL) return event.url.pathname
  if (isRequest(event.req)) return safePathname(event.req.url)
  if (event.path !== undefined) return safePathname(event.path)
  if (isRequest(event.web?.request)) return safePathname(event.web.request.url)
  return '/'
}

/** The Web request on either h3 version. Node's request is read only when there is no other. */
export async function webRequestOf(
  event: NuxtEvent,
  options: { readonly trustProxy: boolean; readonly maxBodySize?: number },
): Promise<Request> {
  if (isRequest(event.req)) return event.req
  if (isRequest(event.web?.request)) return event.web.request
  if (!event.node) throw new TypeError('@authward/nuxt: this event has no request to read.')
  // Loaded only here, so Web runtimes never import Node's modules.
  const { toWebRequest } = await import('@authward/node')
  return toWebRequest(event.node.req as Parameters<typeof toWebRequest>[0], options)
}

/** True when the response can still take a cookie. */
export function canSetCookie(event: NuxtEvent): boolean {
  if ((event.res as { headers?: unknown } | undefined)?.headers instanceof Headers) return true
  const res = event.node?.res as NodeResponseLike | undefined
  return res !== undefined && res.headersSent !== true
}

/** Adds one `Set-Cookie` header to the response on either h3 version. */
export function appendSetCookie(event: NuxtEvent, line: string): void {
  const headers = (event.res as { headers?: unknown } | undefined)?.headers
  if (headers instanceof Headers) {
    headers.append('set-cookie', line)
    return
  }
  const res = event.node?.res as NodeResponseLike | undefined
  if (!res) throw new TypeError('@authward/nuxt: this event has no response to write to.')
  const current = res.getHeader('set-cookie')
  const list = current === undefined ? [] : Array.isArray(current) ? current : [String(current)]
  res.setHeader('set-cookie', [...list, line])
}
