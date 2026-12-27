import {
  isTrustedTarget,
  normalizeBasePath,
  parseUrl,
  sendWithSafeRedirects,
  urlOf,
} from './safe-redirect'
import { type ClientState, createClientState } from './state'
import type { TokenStore } from './storage'

/** Settings for {@link bearerFetch}. */
export interface BearerFetchOptions {
  /** The auth server's origin. The token is only ever sent there. */
  readonly origin: string
  /** Where the session token is kept, such as `secureStoreTokens()`. */
  readonly tokens: TokenStore
  /** Where the auth routes live, for signing out a session that can't be kept. Default `/api/auth`. */
  readonly basePath?: string | undefined
  /** The flow state to share with other helpers. Default: one made from `tokens`. */
  readonly state?: ClientState
  /** The fetch to wrap. Default the global `fetch`. */
  readonly fetch?: typeof fetch
}

/** Routes that can start a session, where the token store is checked first. */
const STARTS_SESSION = /\/(?:(?:sign-in|sign-up)\/|expo\/exchange$)/

async function sessionGone(response: Response, path: string): Promise<boolean> {
  if (!response.ok) return false
  if (path.endsWith('/sign-out')) return true
  if (!path.endsWith('/get-session')) return false
  try {
    return (await response.clone().json()) === null
  } catch {
    return false
  }
}

/** Why the store can't keep a token, or null when it can or doesn't know. */
export async function storageProblem(tokens: TokenStore): Promise<string | null> {
  try {
    await tokens.check?.()
    return null
  } catch (error) {
    return messageOf(error)
  }
}

/** The code for a session token the device would not save. */
export const STORAGE_FAILED = 'TOKEN_STORAGE_FAILED'

const messageOf = (error: unknown): string =>
  `The session token could not be saved on this device, so you are not signed in. ${
    error instanceof Error ? error.message : 'Check the token store passed as `tokens`.'
  }`

/** An answer in the server's error shape, so every client method returns it as `{ error }`. */
const storageFailed = (message: string): Response =>
  new Response(JSON.stringify({ code: STORAGE_FAILED, message }), {
    status: 500,
    headers: { 'content-type': 'application/json' },
  })

/**
 * A `fetch` that sends the stored token as `Authorization: Bearer`, saves the new one from
 * `set-auth-token`, and forgets it after sign-out or when the server says the session is
 * gone. It keeps cookies out of it: the device's cookie jar is neither read nor filled, and
 * the state a browser would keep in cookies travels in headers. Native auth headers are
 * scoped strictly to `origin` + `basePath` and stripped on cross-origin or out-of-scope
 * redirects.
 */
export function bearerFetch(options: BearerFetchOptions): typeof fetch {
  const { tokens } = options
  const send = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  const origin = parseUrl(options.origin)?.origin ?? null
  if (!origin) throw new Error('bearerFetch: origin must be an absolute URL')
  const basePath = normalizeBasePath(options.basePath)
  const state = options.state ?? createClientState(tokens)
  const signOut = (token: string): Promise<unknown> =>
    send(`${origin}${basePath}/sign-out`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'x-authward-client': 'native',
      },
      credentials: 'omit',
      redirect: 'manual',
      body: '{}',
    }).catch(() => undefined)
  const headersFor = async (
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    token: string | null,
  ): Promise<Headers> => {
    const own = init?.headers ?? (input instanceof Request ? input.headers : undefined)
    const headers = new Headers(own)
    headers.set('x-authward-client', 'native')
    const held = await state.header()
    if (held) headers.set('x-authward-state', held)
    if (token && !headers.has('authorization')) headers.set('authorization', `Bearer ${token}`)
    return headers
  }
  const keep = async (response: Response, token: string | null, path: string) => {
    const next = response.headers.get('set-auth-token')
    if (!next) {
      if (token && (await sessionGone(response, path))) await tokens.clear()
      return response
    }
    if (next === token) return response
    try {
      await tokens.set(next)
      return response
    } catch (error) {
      await signOut(next)
      return storageFailed(messageOf(error))
    }
  }
  return async (input, init) => {
    const url = urlOf(input)
    if (!isTrustedTarget(url, origin, basePath)) return send(input, init)
    const pathname = parseUrl(url)?.pathname ?? ''
    const problem = STARTS_SESSION.test(pathname) ? await storageProblem(tokens) : null
    if (problem) return storageFailed(problem)
    const token = await tokens.get()
    const headers = await headersFor(input, init, token)
    const { response, trusted, finalPath } = await sendWithSafeRedirects(
      send,
      input,
      init,
      headers,
      origin,
      basePath,
    )
    if (!trusted) return response
    await state.absorb(response.headers.get('set-auth-state'))
    return keep(response, token, finalPath)
  }
}
