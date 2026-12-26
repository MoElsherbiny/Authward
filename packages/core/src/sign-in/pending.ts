import { parseCookies, serializeCookie } from '../cookies/cookie-header'
import { signValue, verifySignedValue } from '../cookies/signing'
import { bytesToBase64Url } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'
import { AuthwardError } from '../domain/errors'
import type { Verification } from '../domain/models'
import { emitEvent } from '../events/emit'
import { type CookieContext, cookiesFor } from '../session/session-cookies'
import { hashToken } from '../session/token'
import { claimSignInAttempt, clearFailedSignIns } from './lockout'

/** How long a sign-in challenge lasts, in seconds. */
export const CHALLENGE_TTL = 600
/** Wrong codes allowed before the challenge is locked. */
export const MAX_CHALLENGE_FAILURES = 5

const PREFIX = 'sign-in-challenge:'

/** Second-step tries are counted per user, because each correct password starts a new challenge. */
const lockKey = (userId: string): string => `second-factor:${userId}`

/** A sign-in waiting for a second check. */
export interface PendingSignIn {
  readonly userId: string
  readonly method: string
  readonly failures: number
}

function cookieFor(ctx: CookieContext) {
  const base = cookiesFor(ctx).sessionToken
  return { name: base.name.replace(/session_token$/, 'sign_in_challenge'), base }
}

const encode = (p: PendingSignIn): string =>
  `${PREFIX}${p.failures}:${encodeURIComponent(p.method)}:${p.userId}`

function decode(identifier: string): PendingSignIn | null {
  const [failures, method, ...rest] = identifier.slice(PREFIX.length).split(':')
  const userId = rest.join(':')
  if (!failures || !method || !userId) return null
  return { userId, method: decodeURIComponent(method), failures: Number(failures) }
}

/** Stores a pending sign-in and sets its short-lived signed cookie. */
export async function createPendingSignIn(
  ctx: CookieContext,
  userId: string,
  method: string,
): Promise<void> {
  const { context } = ctx
  const token = bytesToBase64Url(randomBytes(32))
  await context.store.create('verification', {
    identifier: encode({ userId, method, failures: 0 }),
    valueHash: await hashToken(token),
    expiresAt: new Date(context.now().getTime() + CHALLENGE_TTL * 1000),
  })
  const { name, base } = cookieFor(ctx)
  const value = await signValue(token, await context.keyring.hmacKey('cookie'))
  ctx.setHeader(
    'set-cookie',
    serializeCookie(name, value, { ...base.attributes, maxAge: CHALLENGE_TTL }),
  )
}

async function findRow(ctx: CookieContext) {
  const signed = parseCookies(ctx.headers.get('cookie')).get(cookieFor(ctx).name)
  if (!signed) return null
  const token = await verifySignedValue(signed, await ctx.context.keyring.hmacKeys('cookie'))
  if (!token) return null
  const where = [{ field: 'valueHash', value: await hashToken(token) }]
  const row = await ctx.context.store.findOne<Verification & Record<string, unknown>>(
    'verification',
    where,
  )
  if (!row?.identifier.startsWith(PREFIX)) return null
  if (row.expiresAt.getTime() <= ctx.context.now().getTime()) return null
  const pending = decode(row.identifier)
  return pending ? { where, pending } : null
}

/**
 * Reads the pending sign-in of this request.
 * @throws AuthwardError CHALLENGE_REQUIRED when there is none or it expired
 */
export async function readPendingSignIn(ctx: CookieContext): Promise<PendingSignIn> {
  const found = await findRow(ctx)
  if (!found) throw new AuthwardError('CHALLENGE_REQUIRED')
  return found.pending
}

/** One reserved try at the second step, from {@link reservePendingAttempt}. */
export interface PendingAttempt {
  readonly pending: PendingSignIn
  /** True when a wrong answer on this try uses up the pending sign-in. */
  readonly last: boolean
}

function lockPending(
  ctx: CookieContext,
  where: readonly { field: string; value: string }[],
): Promise<AuthwardError> {
  return ctx.context.store.deleteMany('verification', where).then(() => {
    clearPendingCookie(ctx)
    return new AuthwardError('CHALLENGE_LOCKED')
  })
}

/**
 * Counts a try before the code is checked, so parallel guesses can't share one count. The
 * count moves only when the stored row still holds the count that was read, and a request
 * that loses that race reads again. Tries also count towards a limit per user across
 * challenges, with the `lockout` settings of `emailAndPassword`.
 * @throws AuthwardError CHALLENGE_LOCKED once the tries are used up, or TOO_MANY_REQUESTS
 * once the user's own limit is
 */
export async function reservePendingAttempt(ctx: CookieContext): Promise<PendingAttempt> {
  for (let round = 0; round < 5; round++) {
    const found = await findRow(ctx)
    if (!found) throw new AuthwardError('CHALLENGE_REQUIRED')
    const { pending, where } = found
    if (pending.failures >= MAX_CHALLENGE_FAILURES) throw await lockPending(ctx, where)
    const next = { ...pending, failures: pending.failures + 1 }
    const moved = await ctx.context.store.updateMany(
      'verification',
      [...where, { field: 'identifier', value: encode(pending) }],
      { identifier: encode(next) },
    )
    if (moved === 0) continue
    await claimSignInAttempt(ctx.context, lockKey(pending.userId))
    return { pending, last: next.failures >= MAX_CHALLENGE_FAILURES }
  }
  throw new AuthwardError('CHALLENGE_REQUIRED')
}

/**
 * Ends a reserved try that failed: the last allowed failure deletes the pending sign-in.
 * @throws AuthwardError CHALLENGE_LOCKED on the last allowed failure
 */
export async function failPendingAttempt(
  ctx: CookieContext,
  attempt: PendingAttempt,
): Promise<void> {
  const { userId, method } = attempt.pending
  await emitEvent(ctx, { type: 'sign-in.challenge-failed', userId, detail: { method } })
  if (!attempt.last) return
  const found = await findRow(ctx)
  if (found) throw await lockPending(ctx, found.where)
  clearPendingCookie(ctx)
  throw new AuthwardError('CHALLENGE_LOCKED')
}

/**
 * Counts a wrong code. The fifth one deletes the pending sign-in. Prefer
 * {@link reservePendingAttempt} before checking a code, so parallel guesses all count.
 * @throws AuthwardError CHALLENGE_LOCKED on the last allowed failure
 */
export async function failPendingSignIn(ctx: CookieContext): Promise<void> {
  await failPendingAttempt(ctx, await reservePendingAttempt(ctx))
}

/**
 * Uses up the pending sign-in. Only the request whose delete removed the row wins.
 * @throws AuthwardError CHALLENGE_REQUIRED when it is gone
 */
export async function consumePendingSignIn(ctx: CookieContext): Promise<PendingSignIn> {
  const found = await findRow(ctx)
  if (!found) throw new AuthwardError('CHALLENGE_REQUIRED')
  const deleted = await ctx.context.store.deleteMany('verification', found.where)
  if (deleted === 0) throw new AuthwardError('CHALLENGE_REQUIRED')
  await clearFailedSignIns(ctx.context, lockKey(found.pending.userId))
  clearPendingCookie(ctx)
  return found.pending
}

/** Deletes the challenge cookie. */
export function clearPendingCookie(ctx: CookieContext): void {
  const { name, base } = cookieFor(ctx)
  ctx.setHeader('set-cookie', serializeCookie(name, '', { ...base.attributes, maxAge: 0 }))
}
