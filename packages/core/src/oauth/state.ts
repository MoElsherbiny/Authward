import type { AuthCookie } from '../cookies/auth-cookies'
import { parseCookies, serializeCookie } from '../cookies/cookie-header'
import { seal, unseal } from '../crypto/sealed'
import { AuthwardError } from '../domain/errors'
import { type CookieContext, flowCookie, readCookie } from '../session/session-cookies'
import { hashToken } from '../session/token'
import { randomToken } from './pkce'

/** How long a sign-in at a provider may take, in seconds. */
export const OAUTH_STATE_TTL = 600

const PURPOSE = 'oauth-state'
const IDENTIFIER = 'oauth-state'

/** What Authward remembers between sending the user to a provider and the callback. */
export interface OAuthState {
  readonly state: string
  readonly providerId: string
  readonly codeVerifier: string
  readonly nonce: string | undefined
  /** Where to send the user after a sign-in. Checked against `trustedOrigins`. */
  readonly callbackURL: string | undefined
  /** Where to send the user when the sign-in fails, with `?error=`. */
  readonly errorCallbackURL: string | undefined
  /** Where to send a user whose account was just made. */
  readonly newUserCallbackURL: string | undefined
  /** Set when a signed-in user is linking a provider instead of signing in. */
  readonly linkUserId: string | undefined
  /**
   * Set by an app flow that finishes elsewhere: the callback signs nobody in and links
   * nothing, and returns a sealed proof of the provider account in `?proof=` instead.
   */
  readonly proveOnly?: boolean | undefined
  readonly expiresAt: number
}

/** The fields a caller sets; the rest are made here. */
export type OAuthStateInput = Omit<OAuthState, 'state' | 'codeVerifier' | 'expiresAt'>

/** Browsers drop a cookie over 4096 bytes, name and attributes included. */
const MAX_SEALED = 3800
/** Sign-ins that may be under way in one browser, one per tab. */
const MAX_FLOWS = 5

/** Each flow has its own cookie, named after its state, so two tabs don't break each other. */
async function cookieFor(ctx: CookieContext, state: string): Promise<AuthCookie> {
  return flowCookie(ctx, `oauth_state_${(await hashToken(state)).slice(0, 8)}`)
}

function clear(ctx: CookieContext, { name, attributes }: AuthCookie): void {
  ctx.setHeader('set-cookie', serializeCookie(name, '', { ...attributes, maxAge: 0 }))
}

/** Drops the oldest flows, so abandoned ones can't fill the browser's cookie space. */
function dropOldFlows(ctx: CookieContext): void {
  const { name: prefix, attributes } = flowCookie(ctx, 'oauth_state_')
  const names = [...parseCookies(ctx.headers.get('cookie')).keys()]
  const flows = names.filter((name) => name.startsWith(prefix))
  for (const name of flows.slice(0, Math.max(0, flows.length - MAX_FLOWS + 1)))
    clear(ctx, { name, attributes })
}

/**
 * Starts an OAuth flow. The state is stored as a hash, server-side, so it works once.
 * The code verifier, nonce and callback URLs go into an encrypted cookie that binds the
 * flow to this browser, so a link with someone else's state cannot finish it.
 * @throws AuthwardError BAD_REQUEST when the callback URLs are too long for a cookie
 */
export async function createOAuthState(
  ctx: CookieContext,
  input: OAuthStateInput,
): Promise<OAuthState> {
  const { context } = ctx
  const expiresAt = context.now().getTime() + OAUTH_STATE_TTL * 1000
  const state: OAuthState = {
    ...input,
    state: randomToken(),
    codeVerifier: randomToken(),
    expiresAt,
  }
  const value = await seal(context, PURPOSE, JSON.stringify(state))
  if (value.length > MAX_SEALED)
    throw new AuthwardError('BAD_REQUEST', { message: 'The callback URLs are too long.' })
  await context.store.create('verification', {
    identifier: IDENTIFIER,
    valueHash: await hashToken(state.state),
    expiresAt: new Date(expiresAt),
  })
  dropOldFlows(ctx)
  const { name, attributes } = await cookieFor(ctx, state.state)
  ctx.setHeader(
    'set-cookie',
    serializeCookie(name, value, { ...attributes, maxAge: OAUTH_STATE_TTL }),
  )
  return state
}

async function readCookieState(ctx: CookieContext, name: string): Promise<OAuthState | null> {
  const sealed = readCookie(ctx, name)
  if (!sealed) return null
  const json = await unseal(ctx.context, PURPOSE, sealed)
  if (!json) return null
  try {
    return JSON.parse(json) as OAuthState
  } catch {
    return null
  }
}

/**
 * Uses up the state of a callback. The `state` must match this browser's cookie and
 * the stored hash, and only the request whose delete removed the hash wins, so a
 * replayed callback fails. A state that does not match leaves other tabs' sign-ins alone.
 * @throws AuthwardError STATE_MISMATCH
 */
export async function consumeOAuthState(
  ctx: CookieContext,
  providerId: string,
  state: string | undefined,
): Promise<OAuthState> {
  if (!state) throw new AuthwardError('STATE_MISMATCH')
  const cookie = await cookieFor(ctx, state)
  const saved = await readCookieState(ctx, cookie.name)
  if (!saved || saved.state !== state || saved.providerId !== providerId)
    throw new AuthwardError('STATE_MISMATCH')
  clear(ctx, cookie)
  const now = ctx.context.now().getTime()
  const deleted = await ctx.context.store.deleteMany('verification', [
    { field: 'valueHash', value: await hashToken(state) },
    { field: 'identifier', value: IDENTIFIER },
  ])
  if (deleted === 0 || saved.expiresAt <= now) throw new AuthwardError('STATE_MISMATCH')
  return saved
}
