/** What {@link wellKnownHandler} needs of an auth instance. */
export interface WellKnownSource {
  readonly handler: (request: Request) => Promise<Response>
  readonly $context: Promise<{ readonly basePath: string }>
}

const DOCUMENTS = ['/.well-known/openid-configuration', '/.well-known/oauth-authorization-server']

/**
 * Serves the provider's discovery documents from the root of your site, where OAuth and MCP
 * clients look first: `/.well-known/oauth-authorization-server`, and the same with the auth
 * path after it (RFC 8414 section 3.1). Put it in front of your other routes.
 * @returns the response, or `null` when the request is for something else
 * @example
 * const wellKnown = wellKnownHandler(auth)
 * export default { fetch: async (request) => (await wellKnown(request)) ?? app.fetch(request) }
 */
export function wellKnownHandler(
  auth: WellKnownSource,
): (request: Request) => Promise<Response | null> {
  return async (request) => {
    const url = new URL(request.url)
    const document = DOCUMENTS.find(
      (path) => url.pathname === path || url.pathname.startsWith(`${path}/`),
    )
    if (!document) return null
    const { basePath } = await auth.$context
    const rest = url.pathname.slice(document.length)
    if (rest !== '' && rest !== basePath) return null
    url.pathname = `${basePath}${document}`
    const { method, headers } = request
    return auth.handler(new Request(url, { method, headers }))
  }
}
