import { findCredentialAccount } from '../../credentials/accounts'
import { verifyPassword } from '../../credentials/verify'
import { AuthwardError } from '../../domain/errors'
import type { Account, Session, User } from '../../domain/models'
import { toPublicRecord } from '../../domain/public-record'
import { type EmitContext, emitEvent } from '../../events/emit'
import type { AuthContext } from '../../services/context'
import type { PublicUser } from '../../session/session-data'
import { claimSignInAttempt, clearFailedSignIns } from '../../sign-in/lockout'
import { isFreshSession } from '../../sign-in/step-up'

/** What the email and password endpoints answer when they have nothing else to say. */
export interface StatusResult {
  readonly status: true
}

/** What happened to an account someone asked to delete. */
export type DeletionOutcome = 'deleted' | 'email-sent' | 'scheduled'

/** What `/delete-user` answers. */
export interface DeleteUserResult extends StatusResult {
  /**
   * `deleted` now, `email-sent` when a link in an email must approve it first, or `scheduled`
   * when a grace period runs and the account can still be saved.
   */
  readonly outcome: DeletionOutcome
}

/** The one `StatusResult` value. */
export const done: StatusResult = { status: true }

/** @throws AuthwardError FEATURE_DISABLED unless `emailAndPassword.enabled` is true */
export function requireEmailPassword(context: AuthContext): void {
  if (!context.resolved.emailAndPassword.enabled) throw new AuthwardError('FEATURE_DISABLED')
}

/** @throws AuthwardError FEATURE_DISABLED when the condition is false */
export function requireFeature(enabled: unknown): void {
  if (!enabled) throw new AuthwardError('FEATURE_DISABLED')
}

/** A user without hidden fields, as clients see it. */
export function publicUser(context: AuthContext, user: User): PublicUser {
  const model = context.schema.user
  if (!model) throw new AuthwardError('INTERNAL_ERROR')
  return toPublicRecord(model, user) as PublicUser
}

/** Words a password should not lean on: the email's name part, the user's name and the app. */
export function passwordHints(context: AuthContext, user: Pick<User, 'email' | 'name'>): string[] {
  return [user.email.split('@')[0] ?? '', user.name, context.appName]
}

type IdentityContext = EmitContext & { readonly context: AuthContext }
type CheckedSession = Pick<Session, 'id' | 'createdAt' | 'userId'>

/**
 * Checks the current password of a signed-in user. Tries are counted per user, whatever
 * address they come from, and the last one allowed ends the session, so someone holding a
 * stolen session can't use it to guess the password.
 * @returns the account that holds the password
 * @throws AuthwardError INVALID_PASSWORD or TOO_MANY_REQUESTS
 */
export async function checkCurrentPassword(
  ctx: IdentityContext,
  session: CheckedSession,
  password: string,
): Promise<Account & Record<string, unknown>> {
  const { context } = ctx
  const { userId } = session
  const last = await claimSignInAttempt(context, `current-password:${userId}`)
  const account = await findCredentialAccount(context.store, userId)
  if (account && (await verifyPassword(context, account.passwordHash, password))) {
    await clearFailedSignIns(context, `current-password:${userId}`)
    return account
  }
  if (!account) await verifyPassword(context, null, password)
  await emitEvent(ctx, { type: 'password.check-failed', userId, sessionId: session.id })
  if (last) {
    const stored = await context.sessions.findById(session.id)
    if (stored) await context.sessions.revoke(stored)
    await emitEvent(ctx, {
      type: 'session.revoked',
      userId,
      sessionId: session.id,
      detail: { reason: 'password-guessing' },
    })
  }
  throw new AuthwardError('INVALID_PASSWORD')
}

/**
 * Confirms a risky change, such as a new email or deleting the account. The user gives their
 * current password, or the session must be fresh: started, or confirmed with the password or a
 * second factor, within `session.freshAge`.
 * @throws AuthwardError INVALID_PASSWORD, TOO_MANY_REQUESTS or SESSION_NOT_FRESH
 */
export async function confirmIdentity(
  ctx: IdentityContext,
  session: CheckedSession,
  password: string | undefined,
): Promise<void> {
  if (password !== undefined) await checkCurrentPassword(ctx, session, password)
  else if (!(await isFreshSession(ctx, session))) throw new AuthwardError('SESSION_NOT_FRESH')
}
