/** Settings for {@link getSessionCookie}. Match them to `advanced.cookiePrefix`. */
export interface SessionCookieOptions {
  /** The cookie name prefix. Default `authward`. */
  readonly cookiePrefix?: string
}

/**
 * Reads the session cookie for a fast check in Next.js middleware (proxy). It only
 * shows that a cookie is there, not that it is valid, so check the session again in
 * the page or action before showing private data.
 * @example
 * export function middleware(request: NextRequest) {
 *   if (!getSessionCookie(request)) return NextResponse.redirect(new URL('/sign-in', request.url))
 * }
 */
export function getSessionCookie(
  request: Request | Headers,
  options: SessionCookieOptions = {},
): string | null {
  const headers = request instanceof Headers ? request : request.headers
  const name = `${options.cookiePrefix ?? 'authward'}.session_token`
  for (const part of (headers.get('cookie') ?? '').split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const key = part.slice(0, index).trim()
    if (key === name || key === `__Host-${name}` || key === `__Secure-${name}`) {
      const value = part.slice(index + 1).trim()
      return value === '' ? null : value
    }
  }
  return null
}
