import { type AfterHookContext, type CookieContext, verifySignedValue } from '@authward/core'
import { impersonationOf } from '../admin/service'
import { deviceCookieHeader, deviceCookieName, newSessionCookie } from './cookies'
import { clearDeviceCookie, deviceSessions } from './service'
import type { MultiSessionSettings } from './settings'

/** A cookie context whose headers go on this response. */
function responseContext(hook: AfterHookContext): CookieContext {
  const { context, headers, request, responseHeaders } = hook
  return {
    context,
    headers,
    request,
    setHeader: (name, value) => responseHeaders.append(name, value),
  }
}

/**
 * After any endpoint that set a session cookie, keeps that session in a device cookie too,
 * so the browser can switch back to it. An older session of the same user on this browser
 * is ended, and nothing is added once the browser holds `maximumSessions` accounts.
 */
export async function trackSession(
  hook: AfterHookContext,
  settings: MultiSessionSettings,
): Promise<void> {
  const ctx = responseContext(hook)
  const set = newSessionCookie(ctx, hook.responseHeaders)
  if (!set) return
  const token = await verifySignedValue(set.signed, await ctx.context.keyring.hmacKeys('cookie'))
  const session = token ? await ctx.context.sessions.findByToken(token) : null
  if (!token || !session) return
  if (ctx.context.schema.impersonation && (await impersonationOf(ctx.context, session.id))) return
  const name = await deviceCookieName(ctx, token)
  let others = 0
  for (const held of await deviceSessions(ctx)) {
    if (held.cookie.name === name) continue
    if (held.session.userId !== session.userId) others += 1
    else {
      await ctx.context.sessions.revoke(held.session)
      clearDeviceCookie(ctx, held.cookie)
    }
  }
  if (others < settings.maximumSessions)
    ctx.setHeader('set-cookie', deviceCookieHeader(ctx, name, set.signed, set.maxAge))
}

/** After sign-out, ends every session this browser holds and deletes their cookies. */
export async function signOutAll(hook: AfterHookContext): Promise<void> {
  const ctx = responseContext(hook)
  for (const held of await deviceSessions(ctx)) {
    await ctx.context.sessions.revoke(held.session)
    clearDeviceCookie(ctx, held.cookie)
  }
}
