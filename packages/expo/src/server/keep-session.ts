import {
  type AfterHook,
  type AfterHookContext,
  authUrl,
  type CookieContext,
  cookiesFor,
  isRedirect,
  type PluginHook,
  parseSetCookie,
  verifySignedValue,
} from '@authward/core'
import { type ExpoFlow, holdSession, openFlow, pendingSignIn, readFlow } from './flow-cookie'

function contextOf(hook: AfterHookContext): CookieContext {
  const { context, headers, request, responseHeaders } = hook
  return {
    context,
    headers,
    request,
    setHeader: (name, value) => responseHeaders.append(name, value),
  }
}

/** The query of a redirect to `/expo/finish`, or null for every other answer. */
function finishRedirect(hook: AfterHookContext): URLSearchParams | null {
  if (!isRedirect(hook.result)) return null
  const finish = new URL(authUrl(hook, '/expo/finish'))
  const target = new URL(hook.result.url, finish)
  const same = target.origin === finish.origin && target.pathname === finish.pathname
  return same ? target.searchParams : null
}

/**
 * The app flow this answer belongs to. A redirect to `/expo/finish` is one by itself. Any
 * other sign-in is one only when it answers the exact two-factor step the flow is waiting
 * for, so a flow someone gave up on never takes over a normal sign-in.
 */
async function flowOf(hook: AfterHookContext, ctx: CookieContext): Promise<ExpoFlow | null> {
  const query = finishRedirect(hook)
  if (query) return (await openFlow(ctx, query.get('flow') ?? undefined)) ?? (await readFlow(ctx))
  const pending = pendingSignIn(ctx)
  if (!pending) return null
  const flow = await readFlow(ctx)
  return flow?.pending === pending ? flow : null
}

/** The signed session value this answer would give the browser. */
function newSession(ctx: CookieContext, lines: readonly string[]): string | undefined {
  const { name } = cookiesFor(ctx).sessionToken
  const set = lines.map(parseSetCookie).filter((cookie) => cookie?.name === name)
  return set.at(-1)?.value || undefined
}

async function keepBrowserSession(hook: AfterHookContext): Promise<undefined> {
  const ctx = contextOf(hook)
  const { responseHeaders } = hook
  const lines = responseHeaders.getSetCookie()
  const signed = newSession(ctx, lines)
  const flow = signed ? await flowOf(hook, ctx) : null
  if (!signed || !flow) return
  const { sessionToken, sessionData } = cookiesFor(ctx)
  const session = new Set([sessionToken.name, sessionData.name])
  responseHeaders.delete('set-cookie')
  responseHeaders.delete('set-auth-token')
  for (const line of lines)
    if (!session.has(parseSetCookie(line)?.name ?? '')) responseHeaders.append('set-cookie', line)
  const token = await verifySignedValue(signed, await ctx.context.keyring.hmacKeys('cookie'))
  if (token) await holdSession(ctx, flow, token)
}

/**
 * Keeps an app's sign-in away from the browser it runs in. The new session goes into its own
 * sealed cookie instead of the session cookie, so whoever is signed in to the website stays
 * signed in. It runs before other hooks, so plugins such as multi-session never see it.
 */
export const keepBrowserSessionHook: PluginHook<AfterHook> = {
  matcher: () => true,
  handler: keepBrowserSession,
  first: true,
}
