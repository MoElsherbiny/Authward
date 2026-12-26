import {
  type AuthContext,
  AuthwardError,
  completeSignIn,
  consumeToken,
  cookiesFor,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  issueToken,
  mayHoldSession,
  requireRecentIdentity,
  requireSession,
  type SessionData,
  type SignInChallenge,
  type StandardSchemaV1,
  steppedUpWithin,
  type User,
} from '@authward/core'
import { z } from 'zod'
import { isBanned } from '../admin/ban'
import { impersonationOf } from '../admin/service'
import type { OneTimeTokenSettings } from './settings'

/** The token purpose, kept apart from every other kind of link. */
const PURPOSE = 'one-time-token'
/** Window (in seconds) within which a source step-up proof counts as recent MFA. */
const STEP_UP_WINDOW = 600

/** Body for `POST /one-time-token/verify`. */
export interface OneTimeTokenBody {
  readonly token: string
}

const tokenBody: StandardSchemaV1<OneTimeTokenBody> = z.object({
  token: z.string().min(1).max(256),
})

/** The one-time token endpoints. */
export type OneTimeTokenEndpoints = {
  readonly generateOneTimeToken: Endpoint<
    '/one-time-token/generate',
    'POST',
    undefined,
    undefined,
    { token: string; expiresAt: Date },
    boolean
  >
  readonly verifyOneTimeToken: Endpoint<
    '/one-time-token/verify',
    'POST',
    typeof tokenBody,
    undefined,
    SessionData | SignInChallenge
  >
}

interface TokenPayload {
  readonly s: string
  readonly o: number
  readonly m: 0 | 1
}

const invalid = (): AuthwardError => new AuthwardError('INVALID_TOKEN')

function originTimestamp(session: {
  readonly createdAt: Date
  readonly originCreatedAt?: unknown
}): number {
  const raw = session.originCreatedAt
  const parsed =
    raw instanceof Date ? raw.getTime() : typeof raw === 'string' ? Date.parse(raw) : Number.NaN
  const created = session.createdAt.getTime()
  return Number.isFinite(parsed) ? Math.min(parsed, created) : created
}

function parsePayload(raw: string): TokenPayload | null {
  try {
    const parsed = JSON.parse(raw) as Partial<TokenPayload>
    if (
      typeof parsed.s === 'string' &&
      parsed.s.length > 0 &&
      typeof parsed.o === 'number' &&
      Number.isFinite(parsed.o) &&
      (parsed.m === 0 || parsed.m === 1)
    )
      return { s: parsed.s, o: parsed.o, m: parsed.m }
    return null
  } catch {
    return null
  }
}

/** True while an admin acts as this session's user. */
async function impersonating(context: AuthContext, sessionId: string): Promise<boolean> {
  return Boolean(context.schema.impersonation && (await impersonationOf(context, sessionId)))
}

/** The user behind a live source session who may still sign in, or null. */
async function userFor(context: AuthContext, sessionId: string) {
  const source = await context.sessions.findById(sessionId)
  const now = context.now().getTime()
  if (!source || source.expiresAt.getTime() <= now) return null
  if (await impersonating(context, source.id)) return null
  const user = await context.store.findOne<User & Record<string, unknown>>('user', [
    { field: 'id', value: source.userId },
  ])
  if (!user || isBanned(user, now) || !(await mayHoldSession({ context }, user.id))) return null
  return { source, user }
}

/** Clamps the session cookie's Max-Age header when `expiresAt` was shortened to `maxLifetime`. */
function replayHeaders(
  ctx: EndpointContext,
  buffered: readonly [string, string][],
  clampedSeconds: number | null,
): void {
  const sessionCookie = `${cookiesFor(ctx).sessionToken.name}=`
  for (const [name, value] of buffered) {
    if (
      clampedSeconds !== null &&
      name.toLowerCase() === 'set-cookie' &&
      value.startsWith(sessionCookie)
    ) {
      ctx.setHeader(name, value.replace(/Max-Age=\d+/i, `Max-Age=${clampedSeconds}`))
    } else {
      ctx.setHeader(name, value)
    }
  }
}

/** Applies the source session's age and `maxLifetime` cap onto the minted session and cookie. */
async function applySourceBounds(
  ctx: EndpointContext,
  result: SessionData,
  buffered: readonly [string, string][],
  bounds: { readonly originAt: number; readonly cap: number; readonly now: number },
): Promise<SessionData> {
  const { originAt, cap, now } = bounds
  const createdAt = new Date(originAt)
  const clampedMs = Math.min(result.session.expiresAt.getTime(), cap)
  const shortened = clampedMs < result.session.expiresAt.getTime()
  const expiresAt = new Date(clampedMs)
  const clampedSeconds = shortened ? Math.max(1, Math.floor((clampedMs - now) / 1000)) : null
  await ctx.context.store.update('session', [{ field: 'id', value: result.session.id }], {
    createdAt,
    expiresAt,
    originCreatedAt: createdAt,
    ...(shortened ? { fixedExpiry: true } : {}),
  })
  const minted = await ctx.context.sessions.findById(result.session.id)
  if (minted) await ctx.context.sessions.update(minted, { originCreatedAt: createdAt })
  replayHeaders(ctx, buffered, clampedSeconds)
  return { ...result, session: { ...result.session, createdAt, expiresAt } }
}

/** Builds the routes to make a token from a session and trade it for a new session. */
export function oneTimeTokenEndpoints(settings: OneTimeTokenSettings): OneTimeTokenEndpoints {
  return {
    /**
     * Makes a short-lived, single-use token for the signed-in user, such as to hand a session to
     * another app. Requires a fresh session (or recent step-up when two-factor is enabled).
     */
    generateOneTimeToken: createEndpoint(
      '/one-time-token/generate',
      { method: 'POST', blockImpersonation: true, serverOnly: settings.serverOnly },
      async (ctx): Promise<{ token: string; expiresAt: Date }> => {
        const current = await requireSession(ctx)
        const { session } = current
        if (await impersonating(ctx.context, session.id))
          throw new AuthwardError('FORBIDDEN', {
            status: 403,
            message: 'A session started by an admin cannot hand itself on.',
          })
        await requireRecentIdentity(ctx, current)
        const live = await ctx.context.sessions.findById(session.id)
        const originAt = originTimestamp(live ?? session)
        const now = ctx.context.now().getTime()
        const maxLifetimeMs = ctx.context.resolved.session.maxLifetime * 1000
        if (originAt + maxLifetimeMs <= now) throw new AuthwardError('SESSION_NOT_FRESH')
        const hasMfa = await steppedUpWithin(ctx, session.id, STEP_UP_WINDOW)
        const payload: TokenPayload = { s: session.id, o: originAt, m: hasMfa ? 1 : 0 }
        const token = await issueToken(
          ctx.context,
          PURPOSE,
          JSON.stringify(payload),
          settings.expiresIn,
        )
        ctx.setHeader('cache-control', 'no-store')
        const expiresAt = new Date(now + settings.expiresIn * 1000)
        return { token, expiresAt }
      },
    ),
    /** Redeems a one-time token and signs the user in through the sign-in gates. */
    verifyOneTimeToken: createEndpoint(
      '/one-time-token/verify',
      { method: 'POST', body: tokenBody },
      async (ctx): Promise<SessionData | SignInChallenge> => {
        const raw = await consumeToken(ctx.context, PURPOSE, ctx.body.token)
        const payload = raw ? parsePayload(raw) : null
        const found = payload ? await userFor(ctx.context, payload.s) : null
        if (!payload || !found) throw invalid()
        const now = ctx.context.now().getTime()
        const originAt = Math.min(payload.o, originTimestamp(found.source))
        const cap = originAt + ctx.context.resolved.session.maxLifetime * 1000
        if (cap <= now) throw invalid()
        const provenMfa =
          payload.m === 1 && (await steppedUpWithin(ctx, found.source.id, STEP_UP_WINDOW))
        const buffered: [string, string][] = []
        const capture: EndpointContext = {
          ...ctx,
          setHeader: (name, value) => void buffered.push([name, value]),
        }
        const result = await completeSignIn(capture, found.user, 'one-time-token', {
          sourceSessionId: found.source.id,
          ...(provenMfa ? { multiFactor: true } : {}),
        })
        if ('challenge' in result) {
          replayHeaders(ctx, buffered, null)
          return result
        }
        const bounded = await applySourceBounds(ctx, result, buffered, { originAt, cap, now })
        await emitEvent(ctx, {
          type: 'one-time-token.used',
          userId: found.user.id,
          sessionId: bounded.session.id,
          detail: { sourceSessionId: found.source.id },
        })
        return bounded
      },
    ),
  }
}
