import { AuthwardError, parseSetCookie, type SetCookieOptions } from '@authward/core'

/** Cookie settings in the shape `cookies().set` from `next/headers` takes. */
export type NextCookieOptions = SetCookieOptions

/** The part of Next.js's cookie store this helper uses. */
export interface CookieStore {
  set(name: string, value: string, options?: NextCookieOptions): unknown
}

export { parseSetCookie }

/** Writes `Set-Cookie` lines into Next.js's cookie store. */
export function setCookieLines(store: CookieStore, lines: readonly string[]): void {
  for (const line of lines) {
    const cookie = parseSetCookie(line)
    if (cookie) store.set(cookie.name, cookie.value, cookie.options)
  }
}

/** Copies every `Set-Cookie` header of a response into Next.js's cookie store. */
export function forwardCookies(store: CookieStore, response: Response): void {
  setCookieLines(store, response.headers.getSetCookie())
}

function parseJson(text: string): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** What {@link withCookies} hands to the call. Spread it into the `auth.api` input. */
export interface ActionCallOptions {
  /** Returns the HTTP response, whose cookies are kept. */
  readonly asResponse: true
  /** Applies the same per-IP limits as the HTTP route: anybody can post to a Server Action. */
  readonly rateLimit: true
}

/**
 * Runs an `auth.api` call in a Server Action and keeps the cookies it sets. Spread the options
 * it gives you: they turn on the rate limits, which plain `auth.api` calls skip. Errors come
 * back as an `AuthwardError`.
 * @example
 * 'use server'
 * const incoming = await headers()
 * await withCookies(await cookies(), (options) =>
 *   auth.api.signInEmail({ body, headers: incoming, ...options }),
 * )
 * @throws AuthwardError with the server's code when the call fails
 */
export async function withCookies<T = unknown>(
  store: CookieStore,
  call: (options: ActionCallOptions) => Promise<Response>,
): Promise<T> {
  const response = await call({ asResponse: true, rateLimit: true })
  forwardCookies(store, response)
  const body = parseJson(await response.text())
  if (response.ok) return body as T
  const error =
    typeof body === 'object' && body !== null ? (body as { code?: string; message?: string }) : {}
  throw new AuthwardError(error.code ?? 'INTERNAL_ERROR', {
    message: error.message ?? response.statusText,
    status: response.status,
  })
}
