/** A running app under test: something that answers a web `Request`. */
export interface IntegrationApp {
  /** Sends one request to the app. A Node server can forward it with `fetch`. */
  readonly fetch: (request: Request) => Promise<Response>
  /** Stops servers or connections after each test. */
  readonly close?: () => void | Promise<void>
}

/** Requests the way a browser on the app's own site sends them. */
export interface Client {
  /** GET an auth route, such as `/get-session`. */
  readonly get: (
    path: string,
    cookie?: string,
    headers?: Record<string, string>,
  ) => Promise<Response>
  /** GET an app route exactly as given, such as `/me`. */
  readonly page: (path: string, cookie?: string) => Promise<Response>
  readonly post: (path: string, body: unknown, options?: PostOptions) => Promise<Response>
  /** Sends an exact body and content type to an auth route. */
  readonly send: (path: string, method: string, type: string, body: string) => Promise<Response>
}

interface PostOptions {
  readonly cookie?: string
  readonly origin?: string
}

/** The `name=value` part of every Set-Cookie line, ready for a Cookie header. */
export function cookiesOf(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
}

/** Builds a {@link Client} for an app. */
export function suiteClient(app: IntegrationApp, baseURL: string, authPath: string): Client {
  const url = (path: string) => `${baseURL}${authPath}${path}`
  return {
    get: (path, cookie = '', headers = {}) =>
      app.fetch(new Request(url(path), { headers: { cookie, ...headers } })),
    page: (path, cookie = '') =>
      app.fetch(new Request(`${baseURL}${path}`, { headers: { cookie } })),
    send: (path, method, type, body) =>
      app.fetch(
        new Request(url(path), {
          method,
          headers: { origin: baseURL, 'content-type': type },
          body,
        }),
      ),
    post: (path, body, options = {}) =>
      app.fetch(
        new Request(url(path), {
          method: 'POST',
          headers: {
            origin: options.origin ?? baseURL,
            'content-type': 'application/json',
            cookie: options.cookie ?? '',
          },
          body: JSON.stringify(body),
        }),
      ),
  }
}

/**
 * A `fetch` for {@link IntegrationApp} that sends each request to a server listening
 * at `base`, keeping its method, path, query, headers and body.
 * @example
 * runIntegrationSuite({ name: 'koa', make: async () => ({ fetch: forwardTo(await listen()) }) })
 */
export function forwardTo(base: string): IntegrationApp['fetch'] {
  return async (request) => {
    const url = new URL(request.url)
    const body = request.method === 'GET' ? null : await request.text()
    return fetch(`${base}${url.pathname}${url.search}`, {
      method: request.method,
      headers: request.headers,
      body,
      redirect: 'manual',
    })
  }
}
