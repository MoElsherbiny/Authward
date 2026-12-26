import { type EndpointContext, type SessionData, seal, unseal } from '@authward/core'
import type { AuthorizeRequest } from './authorize-fields'
import { readIdTokenHint } from './id-token-hint'
import type { Provider } from './provider'

const PURPOSE = 'oidc-reauthentication'
/** Maximum lifetime of a reauthentication redirect note (10 minutes). */
const REAUTH_LIFETIME_MS = 600_000
/** The query parameter that says since when a new sign-in is asked for. */
export const REAUTH_PARAM = 'authward_login_after'

/** Whether the user's session will do, or they must sign in, or already failed to. */
export type SessionCheck = 'ok' | 'sign-in' | 'refused'

interface ReauthNote {
  readonly for: string
  readonly at: number
  readonly exp: number
  readonly sid: string | null
}

/** One request only, so a note from an earlier one in the browser's history is no use. */
const requestKey = ({ client, codeChallenge }: AuthorizeRequest): string =>
  `${client.clientId} ${codeChallenge}`

/** A short-lived sealed note bound to this request, millisecond timestamp, and prior session id. */
export function askedNow(
  ctx: EndpointContext,
  request: AuthorizeRequest,
  priorSessionId: string | null = null,
): Promise<string> {
  const at = ctx.context.now().getTime()
  const note: ReauthNote = {
    for: requestKey(request),
    at,
    exp: at + REAUTH_LIFETIME_MS,
    sid: priorSessionId,
  }
  return seal(ctx.context, PURPOSE, JSON.stringify(note))
}

async function readNote(
  ctx: EndpointContext,
  request: AuthorizeRequest,
): Promise<ReauthNote | null> {
  const value = (ctx.query as Record<string, unknown> | null)?.[REAUTH_PARAM]
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null
  const text = await unseal(ctx.context, PURPOSE, value)
  if (!text) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const note = parsed as Partial<ReauthNote>
  const validShape =
    note.for === requestKey(request) &&
    typeof note.at === 'number' &&
    typeof note.exp === 'number' &&
    (note.sid === null || typeof note.sid === 'string')
  if (!validShape || (note.exp ?? 0) <= ctx.context.now().getTime()) return null
  return note as ReauthNote
}

/** Returns the caller's `REAUTH_PARAM` only if it unseals validly for this request and is unexpired. */
export async function validReauthParam(
  ctx: EndpointContext,
  request: AuthorizeRequest,
): Promise<string | null> {
  const value = (ctx.query as Record<string, unknown> | null)?.[REAUTH_PARAM]
  if (typeof value !== 'string') return null
  return (await readNote(ctx, request)) ? value : null
}

/** Whether the client asked for a sign-in the current session is not. */
async function asksForMore(
  ctx: EndpointContext,
  provider: Provider,
  request: AuthorizeRequest,
  { session, user }: SessionData,
): Promise<'login' | 'age' | 'user' | null> {
  if (request.idTokenHint) {
    const hint = await readIdTokenHint(ctx.context, provider.jwt, request.idTokenHint)
    if (hint && hint.sub !== user.id) return 'user'
  }
  if (request.prompts.has('login') || request.prompts.has('select_account')) return 'login'
  const age = ctx.context.now().getTime() - session.createdAt.getTime()
  return request.maxAge !== null && age > request.maxAge * 1000 ? 'age' : null
}

/**
 * Checks the session against `prompt`, `max_age` and `id_token_hint`. When the user comes back
 * from the sign-in page, the session must be a newer, distinct session created at or after the
 * millisecond the client asked, within the short reauth note lifetime.
 */
export async function checkSession(
  ctx: EndpointContext,
  provider: Provider,
  request: AuthorizeRequest,
  data: SessionData | null,
): Promise<SessionCheck> {
  if (!data) return 'sign-in'
  const missing = await asksForMore(ctx, provider, request, data)
  if (missing === null) return 'ok'
  const note = await readNote(ctx, request)
  if (!note) return 'sign-in'
  if (missing === 'user') return 'refused'
  if (note.sid !== null && data.session.id === note.sid) return 'refused'
  const createdMs = data.session.createdAt.getTime()
  if (createdMs < note.at) return 'refused'
  const nowMs = ctx.context.now().getTime()
  if (request.maxAge !== null && request.maxAge > 0 && nowMs - createdMs > request.maxAge * 1000)
    return 'refused'
  return 'ok'
}
