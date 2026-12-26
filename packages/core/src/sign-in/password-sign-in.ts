import { findCredentialAccount } from '../credentials/accounts'
import { verifyPassword } from '../credentials/verify'
import type { User } from '../domain/models'
import { emitEvent } from '../events/emit'
import type { EndpointContext } from '../http/endpoint'
import type { SessionData } from '../session/session-data'
import { completeSignIn } from './gate'
import { rememberDevice } from './known-device'
import { claimPasswordTry } from './password-tries'
import type { SignInChallenge } from './types'

type UserRow = User & Record<string, unknown>

/** What {@link checkPasswordSignIn} takes. */
export interface PasswordSignInInput {
  /** What the user typed to name the account, such as an email or a username. */
  readonly identifier: string
  readonly password: string
  /** The sign-in method, for events. */
  readonly method: string
  /** Finds the account the identifier names. */
  readonly findUser: () => Promise<UserRow | null>
  /** Facts for the failure event. Never the password. */
  readonly detail?: Readonly<Record<string, unknown>>
}

/** Saves a stronger hash, unless the password changed since it was checked. */
async function upgradeHash(
  ctx: EndpointContext,
  account: { readonly id: string; readonly passwordHash: string },
  password: string,
): Promise<boolean> {
  const { hasher } = ctx.context.resolved.emailAndPassword
  if (!hasher.needsRehash?.(account.passwordHash)) return stillCurrent(ctx, account)
  const passwordHash = await hasher.hash(password)
  const same = [
    { field: 'id', value: account.id },
    { field: 'passwordHash', value: account.passwordHash },
  ]
  return (await ctx.context.store.updateMany('account', same, { passwordHash })) > 0
}

/** A reset may finish while the old password is being checked. The old one must then fail. */
async function stillCurrent(
  ctx: EndpointContext,
  account: { readonly id: string; readonly passwordHash: string },
): Promise<boolean> {
  const row = await ctx.context.store.findOne<{ passwordHash: string | null }>('account', [
    { field: 'id', value: account.id },
  ])
  return row?.passwordHash === account.passwordHash
}

/**
 * Checks an identifier and password the way every password sign-in should: tries are counted
 * before the check, an unknown identifier costs the same as a wrong password, a device that
 * signed in before and each network have counts of their own, and an old hash is upgraded. Go on with
 * {@link finishPasswordSignIn} once your own checks pass.
 * @returns the user, or `null` for a wrong password or an unknown identifier
 * @throws AuthwardError TOO_MANY_REQUESTS while locked
 */
export async function checkPasswordSignIn(
  ctx: EndpointContext,
  input: PasswordSignInInput,
): Promise<UserRow | null> {
  const { context } = ctx
  const tries = await claimPasswordTry(ctx, input.identifier)
  const user = await input.findUser()
  const account = user ? await findCredentialAccount(context.store, user.id) : null
  const passwordHash = account?.passwordHash
  const valid = await verifyPassword(context, passwordHash, input.password)
  const checked = account && passwordHash ? { id: account.id, passwordHash } : null
  if (!user || !valid || !checked || !(await upgradeHash(ctx, checked, input.password))) {
    await emitEvent(ctx, {
      type: 'sign-in.failed',
      userId: user?.id ?? null,
      detail: { method: input.method, ...input.detail },
    })
    return null
  }
  await tries.clear()
  return user
}

/**
 * Finishes a password sign-in through the sign-in gate, and remembers this device for the
 * identifier.
 * @throws AuthwardError SIGN_IN_BLOCKED
 */
export async function finishPasswordSignIn(
  ctx: EndpointContext,
  user: UserRow,
  input: Pick<PasswordSignInInput, 'identifier' | 'method'>,
): Promise<SessionData | SignInChallenge> {
  const result = await completeSignIn(ctx, user, input.method)
  if (!('challenge' in result)) await rememberDevice(ctx, input.identifier)
  return result
}
