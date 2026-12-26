import type { ResolvedCookieOptions } from '../options/session-types'
import { type CookieAttributes, parseCookies } from './cookie-header'

/** One Authward cookie: its full name and the attributes it is set with. */
export interface AuthCookie {
  readonly name: string
  readonly attributes: CookieAttributes
}

/** Every cookie Authward sets. */
export interface AuthCookies {
  /** The signed session token. */
  readonly sessionToken: AuthCookie
  /** The optional signed session copy, when the cookie cache is on. */
  readonly sessionData: AuthCookie
}

const LOCAL_HOST = /^(?:localhost|[a-z0-9-]+\.localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i

/**
 * Whether a call with headers but no URL, such as `auth.api.getSession({ headers })`, came over
 * plain http on this machine: the host is local, or unknown while the unsecured cookie is there.
 */
function plainLocalCall(prefix: string, headers: Headers): boolean {
  if (headers.get('x-forwarded-proto')?.split(',').at(-1)?.trim() === 'https') return false
  const host = headers.get('host')
  if (host !== null && !LOCAL_HOST.test(host)) return false
  const names = [...parseCookies(headers.get('cookie')).keys()]
  return names.some((name) => name.startsWith(`${prefix}.`))
}

/**
 * Decides whether cookies need the `Secure` flag: the option wins, then the base URL,
 * then the request URL. A call with only headers counts as secure unless it is clearly local.
 */
export function useSecureCookies(
  cookies: ResolvedCookieOptions,
  baseURL: string | undefined,
  request: Request | undefined,
  headers?: Headers,
): boolean {
  if (cookies.secure !== undefined) return cookies.secure
  if (baseURL) return baseURL.startsWith('https:')
  if (request) return new URL(request.url).protocol === 'https:'
  return !(headers && plainLocalCall(cookies.prefix, headers))
}

/**
 * Names and attributes for every Authward cookie. Secure cookies get the `__Host-` prefix,
 * which browsers only accept over HTTPS, on `Path=/` and with no `Domain`, so no other
 * host, not even a subdomain, can set or overwrite them. Cookies shared across subdomains
 * get `__Secure-` instead.
 */
export function getAuthCookies(
  cookies: ResolvedCookieOptions,
  baseURL: string | undefined,
  request: Request | undefined,
  headers?: Headers,
): AuthCookies {
  const secure = useSecureCookies(cookies, baseURL, request, headers)
  const lock = cookies.domain ? '__Secure-' : '__Host-'
  const start = `${secure ? lock : ''}${cookies.prefix}`
  const attributes: CookieAttributes = {
    httpOnly: true,
    secure,
    // Browsers drop SameSite=None and Partitioned cookies that are not Secure.
    sameSite: cookies.sameSite === 'None' && !secure ? 'Lax' : cookies.sameSite,
    path: '/',
    ...(cookies.domain ? { domain: cookies.domain } : {}),
    ...(cookies.partitioned && secure ? { partitioned: true } : {}),
  }
  return {
    sessionToken: { name: `${start}.session_token`, attributes },
    sessionData: { name: `${start}.session_data`, attributes },
  }
}
