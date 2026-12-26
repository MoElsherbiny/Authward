import { AuthwardError } from '../domain/errors'
import { isTrustedOrigin } from '../options/origin-pattern'
import type { EndpointContext } from './endpoint'

/** The part of an endpoint context the URL helpers need. */
export type UrlContext = Pick<EndpointContext, 'context' | 'request'>

const LOCAL_BASE = 'http://local.invalid'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** True for a request origin that can be trusted without `baseURL`: listed, or local. */
function trustedRequestOrigin(ctx: UrlContext, origin: string): boolean {
  if (isTrustedOrigin(origin, ctx.context.trustedOrigins)) return true
  const { hostname } = new URL(origin)
  return LOOPBACK_HOSTS.has(hostname) || hostname.endsWith('.localhost')
}

/**
 * The public origin of the auth server, for links in emails: `baseURL`, or else the
 * request's origin when it is in `trustedOrigins` or is a local address. Any other
 * request origin is refused, because the `Host` header can be forged and would let an
 * attacker get password reset links pointed at their own site.
 * @throws AuthwardError BAD_REQUEST when no trusted origin is known
 */
export function authOrigin(ctx: UrlContext): string {
  if (ctx.context.baseURL) return ctx.context.baseURL
  const origin = ctx.request ? new URL(ctx.request.url).origin : null
  if (origin && trustedRequestOrigin(ctx, origin)) return origin
  throw new AuthwardError('BAD_REQUEST', {
    message: 'Set baseURL so Authward can build links. The request origin is not trusted.',
  })
}

/** Builds a full link to an auth route, such as the email verification link. */
export function authUrl(
  ctx: UrlContext,
  path: string,
  query: Readonly<Record<string, string | undefined>> = {},
): string {
  const url = new URL(`${ctx.context.basePath}${path}`, authOrigin(ctx))
  for (const [key, value] of Object.entries(query))
    if (value !== undefined) url.searchParams.set(key, value)
  return url.toString()
}

const hasControlCharacter = (value: string): boolean =>
  [...value].some((char) => (char.codePointAt(0) ?? 0) < 0x20 || char === '\u007f')

function allowedOrigins(ctx: UrlContext): Set<string> {
  const origins = new Set(ctx.context.trustedOrigins)
  if (ctx.context.baseURL) origins.add(ctx.context.baseURL)
  else if (ctx.request) {
    const origin = new URL(ctx.request.url).origin
    if (trustedRequestOrigin(ctx, origin)) origins.add(origin)
  }
  return origins
}

/**
 * Resolves a path the way a browser does and returns it only while it stays on this site.
 * `/.//evil.com` looks local, but resolving it gives `//evil.com`, which is another site.
 */
function localPath(path: string): string {
  const parsed = new URL(path, LOCAL_BASE)
  if (parsed.origin !== LOCAL_BASE || parsed.pathname.startsWith('//'))
    throw new AuthwardError('INVALID_CALLBACK_URL')
  return `${parsed.pathname}${parsed.search}${parsed.hash}`
}

/**
 * Checks a callback URL before Authward redirects to it, so links cannot send users
 * to another site. A path such as `/dashboard` is allowed, and so is a full URL on the
 * app's origin or a trusted origin. `//evil.com` and `javascript:` are refused.
 * @returns the URL with its path resolved, or `undefined` when none was given
 * @throws AuthwardError INVALID_CALLBACK_URL
 */
export function checkCallbackURL(ctx: UrlContext, url: string | undefined): string | undefined {
  if (url === undefined || url === '') return undefined
  if (/^\/(?![/\\])/.test(url) && !hasControlCharacter(url)) return localPath(url)
  try {
    const parsed = new URL(url)
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !parsed.username &&
      !parsed.password &&
      isTrustedOrigin(parsed.origin, allowedOrigins(ctx))
    )
      return parsed.toString()
  } catch {
    // Not an absolute URL either: refused below.
  }
  throw new AuthwardError('INVALID_CALLBACK_URL')
}

/**
 * Adds query parameters to a path or full URL, keeping a path relative.
 * @throws AuthwardError INVALID_CALLBACK_URL for a path that resolves to another site
 */
export function withQuery(url: string, query: Readonly<Record<string, string>>): string {
  const relative = url.startsWith('/')
  const parsed = new URL(url, LOCAL_BASE)
  for (const [key, value] of Object.entries(query)) parsed.searchParams.set(key, value)
  return relative
    ? localPath(`${parsed.pathname}${parsed.search}${parsed.hash}`)
    : parsed.toString()
}
