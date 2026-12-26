import {
  type AuthCookie,
  type CookieContext,
  flowCookie,
  hashToken,
  parseCookies,
  seal,
  serializeCookie,
  unseal,
} from '@authward/core'
import { REQUEST_TTL_MS } from './cache'

const PURPOSE = 'saml-state'

/** What the browser keeps between sending the user to the identity provider and the answer. */
export interface SamlState {
  /** The row id of the connection. */
  readonly connectionId: string
  /** The id of the request sent, which the answer's `InResponseTo` must carry. */
  readonly requestId: string
  /** A random value sent as `RelayState`, which must come back unchanged. */
  readonly relay: string
  readonly callbackURL: string | undefined
  readonly errorCallbackURL: string | undefined
  readonly newUserCallbackURL: string | undefined
  readonly expiresAt: number
}

const cookieFor = (ctx: CookieContext): AuthCookie => flowCookie(ctx, 'saml_state')

/** A random value for `RelayState`, 32 bytes as hex. */
export function randomRelay(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Saves the state in an encrypted, HTTP-only cookie that lasts as long as the request. */
export async function saveState(ctx: CookieContext, state: SamlState): Promise<void> {
  const { name, attributes } = cookieFor(ctx)
  const value = await seal(ctx.context, PURPOSE, JSON.stringify(state))
  ctx.setHeader(
    'set-cookie',
    serializeCookie(name, value, { ...attributes, maxAge: REQUEST_TTL_MS / 1000 }),
  )
}

/** Reads the state and deletes the cookie, so it is used once. Expired state reads as none. */
export async function takeState(ctx: CookieContext): Promise<SamlState | null> {
  const { name, attributes } = cookieFor(ctx)
  const sealed = parseCookies(ctx.headers.get('cookie')).get(name)
  if (!sealed) return null
  ctx.setHeader('set-cookie', serializeCookie(name, '', { ...attributes, maxAge: 0 }))
  const json = await unseal(ctx.context, PURPOSE, sealed)
  if (!json) return null
  try {
    const state = JSON.parse(json) as SamlState
    return state.expiresAt > ctx.context.now().getTime() ? state : null
  } catch {
    return null
  }
}

/** Compares two strings in time that does not depend on where they differ. */
export async function sameValue(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([hashToken(a), hashToken(b)])
  let diff = 0
  for (let index = 0; index < x.length; index++) diff |= x.charCodeAt(index) ^ y.charCodeAt(index)
  return diff === 0
}
