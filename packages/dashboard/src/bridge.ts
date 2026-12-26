import type { AuthContext } from '@authward/core'

type Handler = { readonly handler: (request: Request) => Promise<Response> }

/** What one call to an Authward route answered. */
export interface BridgeAnswer<T> {
  readonly status: number
  readonly data: T | null
  /** The error code when the route refused, such as `ADMIN_PERMISSION_DENIED`. */
  readonly code: string | undefined
}

/** Headers never copied from the browser's request to the internal one. */
const DROPPED = new Set([
  'host',
  'content-type',
  'content-length',
  'transfer-encoding',
  'connection',
  'accept-encoding',
  'origin',
  'referer',
])

/**
 * Calls Authward's own routes for one dashboard request, through `auth.handler`, so
 * every check still runs: session, permissions, rate limits, the origin check and the
 * audit log. The browser's cookies and client headers go along; new cookies, such as a
 * refreshed session, are collected for the dashboard's answer.
 */
export class AuthBridge {
  /** `Set-Cookie` headers from every call, to send on to the browser. */
  readonly cookies: string[] = []
  private readonly root: string

  constructor(
    private readonly auth: Handler,
    context: Pick<AuthContext, 'baseURL' | 'basePath'>,
    private readonly request: Request,
  ) {
    const origin = context.baseURL ? new URL(context.baseURL).origin : new URL(request.url).origin
    this.root = `${origin}${context.basePath}`
  }

  /** `GET` a route with a query. */
  get<T>(
    path: string,
    query: Record<string, string | number | undefined> = {},
  ): Promise<BridgeAnswer<T>> {
    const url = new URL(`${this.root}${path}`)
    for (const [key, value] of Object.entries(query))
      if (value !== undefined && value !== '') url.searchParams.set(key, String(value))
    return this.send<T>(new Request(url, { method: 'GET', headers: this.headers() }))
  }

  /**
   * `POST` JSON to a route. Only for a browser request that passed the dashboard's origin
   * and form-token checks; its `Origin` is sent on so Authward checks it again.
   */
  post<T>(path: string, body: Record<string, unknown>): Promise<BridgeAnswer<T>> {
    const headers = this.headers()
    headers.set('content-type', 'application/json')
    const origin = this.request.headers.get('origin')
    if (origin) headers.set('origin', origin)
    const init = { method: 'POST', headers, body: JSON.stringify(body) }
    return this.send<T>(new Request(`${this.root}${path}`, init))
  }

  private headers(): Headers {
    const headers = new Headers()
    this.request.headers.forEach((value, name) => {
      if (!DROPPED.has(name.toLowerCase())) headers.set(name, value)
    })
    headers.set('accept', 'application/json')
    return headers
  }

  private async send<T>(request: Request): Promise<BridgeAnswer<T>> {
    const response = await this.auth.handler(request)
    this.cookies.push(...response.headers.getSetCookie())
    const text = await response.text()
    const json = parse(text)
    if (response.ok) return { status: response.status, data: json as T, code: undefined }
    const code = json && typeof json === 'object' && 'code' in json ? json.code : undefined
    return {
      status: response.status,
      data: null,
      code: typeof code === 'string' ? code : undefined,
    }
  }
}

function parse(text: string): unknown {
  if (text === '') return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
