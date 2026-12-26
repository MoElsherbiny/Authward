import {
  AuthwardError,
  assertNotBlocked,
  consumeToken,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  hashToken,
  linkToUser,
  openProviderProof,
  requireSession,
  type SessionData,
  startSession,
  timingSafeEqual,
  toSessionData,
  type User,
  utf8ToBytes,
} from '@authward/core'
import { expoError } from './errors'
import { CODE_PURPOSE, LINK_CODE_PURPOSE } from './finish-endpoint'
import { exchangeBody, linkBody } from './schemas'

/** `POST /expo/exchange`. */
export type ExpoExchangeEndpoint = Endpoint<
  '/expo/exchange',
  'POST',
  typeof exchangeBody,
  undefined,
  SessionData
>

/** The S256 challenge of a verifier, as base64url without padding (RFC 7636). */
export async function challengeOf(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8ToBytes(verifier)))
  let binary = ''
  for (const byte of digest) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Uses up a one-time code and checks its verifier. The code is gone after the first try,
 * right or wrong, so a stolen code can't be guessed against.
 * @returns what the code stands for, after the challenge
 */
async function redeem(
  ctx: EndpointContext,
  purpose: string,
  body: { readonly code: string; readonly verifier: string },
): Promise<string> {
  const subject = await consumeToken(ctx.context, purpose, body.code)
  const split = subject ? subject.indexOf(':') : -1
  if (!subject || split < 1) throw expoError('EXPO_INVALID_CODE')
  const expected = utf8ToBytes(subject.slice(0, split))
  if (!timingSafeEqual(expected, utf8ToBytes(await challengeOf(body.verifier))))
    throw expoError('EXPO_INVALID_CODE')
  return subject.slice(split + 1)
}

/**
 * Builds `POST /expo/exchange`: the app trades the one-time code and its PKCE verifier for
 * a session. The response carries the session token in `set-auth-token`.
 */
export function expoExchangeEndpoint(): ExpoExchangeEndpoint {
  return createEndpoint(
    '/expo/exchange',
    { method: 'POST', body: exchangeBody },
    async (ctx): Promise<SessionData> => {
      ctx.setHeader('cache-control', 'no-store')
      const subject = await redeem(ctx, CODE_PURPOSE, ctx.body)
      // The browser session it came from and the user. Only the user may hold ":".
      const [, from, userId] = /^([^:]+):(.+)$/.exec(subject) ?? []
      if (!from || !userId) throw expoError('EXPO_INVALID_CODE')
      const user = await ctx.context.store.findOne<User & Record<string, unknown>>('user', [
        { field: 'id', value: userId },
      ])
      if (!user) throw expoError('EXPO_INVALID_CODE')
      // The user may have been banned or turned off since the browser step.
      await assertNotBlocked(ctx, user, 'expo')
      const session = await startSession(ctx, user.id)
      await emitEvent(ctx, {
        type: 'expo.signed-in',
        userId: user.id,
        sessionId: session.id,
        detail: { sourceSessionId: decodeURIComponent(from) },
      })
      return toSessionData(ctx.context.schema, session, user)
    },
  )
}

/** `POST /expo/link`. */
export type ExpoLinkEndpoint = Endpoint<
  '/expo/link',
  'POST',
  typeof linkBody,
  undefined,
  { status: boolean }
>

/**
 * Builds `POST /expo/link`: the app that started linking finishes it. The account is added
 * here and not in the browser, so sending someone else a linking address can never attach
 * their provider account to the sender: only the app holds the verifier.
 */
export function expoLinkEndpoint(): ExpoLinkEndpoint {
  return createEndpoint(
    '/expo/link',
    { method: 'POST', body: linkBody },
    async (ctx): Promise<{ status: boolean }> => {
      ctx.setHeader('cache-control', 'no-store')
      const { user } = await requireSession(ctx)
      const rest = await redeem(ctx, LINK_CODE_PURPOSE, ctx.body)
      if (rest !== `${await hashToken(ctx.body.proof)}:${user.id}`)
        throw expoError('EXPO_INVALID_CODE')
      if (!ctx.context.resolved.accountLinking.enabled) throw new AuthwardError('FEATURE_DISABLED')
      await linkToUser(ctx, user.id, await openProviderProof(ctx, ctx.body.proof))
      return { status: true }
    },
  )
}
