import { parseSetCookie } from '../cookies/set-cookie'
import type { AuthOptions } from '../options/types'
import type { InferSessionData } from './infer-types'

/** A session read by a framework integration, with the cookies it must pass on. */
export interface SessionRead<O = AuthOptions> {
  /** The signed-in session and user, or `null`. */
  readonly data: InferSessionData<O> | null
  /**
   * `Set-Cookie` lines for the browser: a renewed session, or the removal of a dead cookie.
   * Dropping them signs an active user out early, because the stored session was extended.
   */
  readonly cookies: readonly string[]
}

/** Settings for {@link readSession}. */
export interface ReadSessionOptions {
  /** Set this to `false` where no cookie can be sent. The session is then never extended. */
  readonly canSetCookies?: boolean
}

type GetSession = (input: { headers: Headers; returnHeaders: true }) => Promise<{
  data: unknown
  headers: Headers
}>

type PeekSession = (input: { headers: Headers }) => Promise<unknown>

/**
 * Reads the session for a framework integration. Send every line of `cookies` with the
 * response: a server read may extend the session, and the browser has to hear about it.
 * @example
 * const { data, cookies } = await readSession(auth, request.headers)
 */
export async function readSession<O = AuthOptions>(
  auth: { readonly api: object },
  headers: HeadersInit,
  options: ReadSessionOptions = {},
): Promise<SessionRead<O>> {
  const input = { headers: new Headers(headers) }
  if (options.canSetCookies === false) {
    const data = await (auth.api as { getSession: PeekSession }).getSession(input)
    return { data: data as SessionRead<O>['data'], cookies: [] }
  }
  const read = await (auth.api as { getSession: GetSession }).getSession({
    ...input,
    returnHeaders: true,
  })
  return { data: read.data as SessionRead<O>['data'], cookies: read.headers.getSetCookie() }
}

const nameOf = (line: string): string | undefined => parseSetCookie(line)?.name

/**
 * The cookies of {@link readSession} that these headers don't set yet. A cookie the page sets
 * itself wins, so renewing a session never undoes a sign-in or sign-out by the page.
 */
export function missingCookies(headers: Headers, cookies: readonly string[]): string[] {
  const taken = new Set(headers.getSetCookie().map(nameOf))
  return cookies.filter((line) => !taken.has(nameOf(line)))
}

/**
 * Adds the {@link missingCookies} to a finished response.
 * @returns the same response, or a copy when its headers can't be changed
 */
export function addSessionCookies(response: Response, cookies: readonly string[]): Response {
  const missing = missingCookies(response.headers, cookies)
  if (missing.length === 0) return response
  try {
    for (const line of missing) response.headers.append('set-cookie', line)
    return response
  } catch {
    // Responses from `fetch` and `Response.redirect` have fixed headers.
    const headers = new Headers(response.headers)
    for (const line of missing) headers.append('set-cookie', line)
    const { status, statusText } = response
    return new Response(response.body, { status, statusText, headers })
  }
}
