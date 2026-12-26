import {
  type CookieContext,
  cookiesFor,
  parseCookies,
  seal,
  serializeCookie,
  unseal,
} from '@authward/core'
import { REQUEST_TTL_MS } from './cache'

const PURPOSE = 'saml-logout'

/** What the browser keeps while the user signs out at the identity provider. */
interface LogoutState {
  readonly callbackURL: string
  readonly expiresAt: number
}

function cookieFor(ctx: CookieContext) {
  const { name, attributes } = cookiesFor(ctx).sessionToken
  return { name: name.replace(/session_token$/, 'saml_logout'), attributes }
}

/** Remembers where to go after signing out, in an encrypted cookie and not in the URL. */
export async function saveLogout(ctx: CookieContext, callbackURL: string): Promise<void> {
  const { name, attributes } = cookieFor(ctx)
  const expiresAt = ctx.context.now().getTime() + REQUEST_TTL_MS
  const value = await seal(ctx.context, PURPOSE, JSON.stringify({ callbackURL, expiresAt }))
  ctx.setHeader(
    'set-cookie',
    serializeCookie(name, value, { ...attributes, maxAge: REQUEST_TTL_MS / 1000 }),
  )
}

/** Where to go after signing out, once. */
export async function takeLogout(ctx: CookieContext): Promise<string | null> {
  const { name, attributes } = cookieFor(ctx)
  const sealed = parseCookies(ctx.headers.get('cookie')).get(name)
  if (!sealed) return null
  ctx.setHeader('set-cookie', serializeCookie(name, '', { ...attributes, maxAge: 0 }))
  const json = await unseal(ctx.context, PURPOSE, sealed)
  if (!json) return null
  const state = JSON.parse(json) as LogoutState
  return state.expiresAt > ctx.context.now().getTime() ? state.callbackURL : null
}
