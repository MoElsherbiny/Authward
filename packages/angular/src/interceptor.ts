import type { HttpInterceptorFn } from '@angular/common/http'
import { inject, REQUEST } from '@angular/core'
import { AUTHWARD_CONFIG } from './provide'

const BASE = 'https://relative.invalid'

/**
 * The URL's origin, or `null` for a URL that stays on the app's own origin. It parses the
 * way browsers and `fetch` do, so `/\\evil.com` and `//evil.com` count as other origins.
 */
function originOf(url: string): string | null {
  try {
    const origin = new URL(url, BASE).origin
    return origin === BASE ? null : origin
  } catch {
    return 'invalid'
  }
}

/**
 * Sends the user's cookies with `HttpClient` requests to your own API, and to nothing else.
 * In the browser it sets `withCredentials` for the origins in `credentialOrigins`. While
 * rendering on the server it copies the page request's `Cookie` header onto requests to
 * the app's own origin and those origins, so data loads as the signed-in user.
 * @example
 * provideHttpClient(withInterceptors([authInterceptor]))
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const config = inject(AUTHWARD_CONFIG, { optional: true })
  const origin = originOf(req.url)
  const trusted = origin === null || (config?.credentialOrigins.has(origin) ?? false)
  if (!trusted) return next(req)
  const pageRequest = inject(REQUEST, { optional: true })
  const cookie = pageRequest?.headers.get('cookie')
  if (cookie && !req.headers.has('cookie')) {
    return next(req.clone({ setHeaders: { cookie }, withCredentials: origin !== null }))
  }
  return origin === null ? next(req) : next(req.clone({ withCredentials: true }))
}
