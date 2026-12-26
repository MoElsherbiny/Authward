import { findUserByEmail, findUserById, normalizeEmail } from '../credentials/accounts'
import { notifyAccount } from '../credentials/notify'
import { claimUnverifiedUser } from '../credentials/unproven'
import { AuthwardError, isAuthwardError } from '../domain/errors'
import type { Account, User } from '../domain/models'
import { emitEvent } from '../events/emit'
import type { EndpointContext } from '../http/endpoint'
import { isNarrower, newTokenColumns, tokenColumns } from './token-store'
import type { OAuthProfile, OAuthProvider, OAuthTokens } from './types'

type UserRow = User & Record<string, unknown>
/** An account row, with any extra columns. */
export type AccountRow = Account & Record<string, unknown>

/** The result of a provider sign-in: the user, and whether they are new. */
export interface ProviderUser {
  readonly user: UserRow
  readonly isNew: boolean
}

interface Input {
  readonly provider: OAuthProvider
  readonly profile: OAuthProfile
  readonly tokens: OAuthTokens
  /**
   * Treats this provider as trusted for linking, as if it were in `trustedProviders`. For
   * plugins whose providers are made at run time, such as enterprise SSO on a verified domain.
   */
  readonly trusted?: boolean
}

/**
 * Finds the account a provider profile already belongs to. Ids are compared again in code,
 * since a database may ignore letter case and two provider ids can differ only by it.
 */
export async function findProviderAccount(
  ctx: EndpointContext,
  providerId: string,
  accountId: string,
): Promise<AccountRow | null> {
  const row = await ctx.context.store.findOne<AccountRow>('account', [
    { field: 'providerId', value: providerId },
    { field: 'accountId', value: accountId },
  ])
  return row && row.providerId === providerId && row.accountId === accountId ? row : null
}

/** True when another request saved the same row first. */
const isConflict = (error: unknown): boolean => isAuthwardError(error) && error.code === 'CONFLICT'

/**
 * Adds the provider account to a user. When another request linked the same account a moment
 * earlier, the result is the same if it went to this user, and an error if it did not.
 */
async function addAccount(ctx: EndpointContext, user: UserRow, input: Input): Promise<void> {
  const userId = user.id
  try {
    await ctx.context.store.create('account', {
      userId,
      providerId: input.provider.id,
      accountId: input.profile.id,
      ...(await newTokenColumns(ctx.context, input.tokens)),
    })
  } catch (error) {
    if (!isConflict(error)) throw error
    const winner = await findProviderAccount(ctx, input.provider.id, input.profile.id)
    if (winner?.userId !== userId) throw new AuthwardError('ACCOUNT_ALREADY_LINKED')
    return
  }
  await emitEvent(ctx, {
    type: 'account.linked',
    userId,
    detail: { providerId: input.provider.id },
  })
  await notifyAccount(ctx, user, 'account-linked', input.provider.id)
}

async function updateTokens(ctx: EndpointContext, account: AccountRow, tokens: OAuthTokens) {
  const columns = await tokenColumns(ctx.context, tokens)
  if (Object.keys(columns).length > 0)
    await ctx.context.store.update('account', [{ field: 'id', value: account.id }], columns)
}

/**
 * Links a provider account to a signed-in user. The provider must say that it checked the
 * email, because some let anyone type any address into their profile.
 * @throws AuthwardError ACCOUNT_ALREADY_LINKED or EMAIL_DOES_NOT_MATCH
 */
export async function linkToUser(
  ctx: EndpointContext,
  userId: string,
  input: Input,
): Promise<void> {
  const existing = await findProviderAccount(ctx, input.provider.id, input.profile.id)
  if (existing && existing.userId !== userId) throw new AuthwardError('ACCOUNT_ALREADY_LINKED')
  if (existing) return updateTokens(ctx, existing, input.tokens)
  const user = await findUserById(ctx.context.store, userId)
  if (!user) throw new AuthwardError('UNAUTHORIZED')
  const { email, emailVerified } = input.profile
  const sameEmail = email !== undefined && emailVerified && normalizeEmail(email) === user.email
  if (!sameEmail && !ctx.context.resolved.accountLinking.allowDifferentEmails)
    throw new AuthwardError('EMAIL_DOES_NOT_MATCH')
  await addAccount(ctx, user, input)
}

/**
 * Whether a provider account may join the user with the same email. Allowed only for trusted
 * providers that say the email is verified.
 */
function mayAutoLink(ctx: EndpointContext, input: Input): boolean {
  const linking = ctx.context.resolved.accountLinking
  return (
    linking.enabled &&
    (input.trusted === true || linking.trustedProviders.includes(input.provider.id)) &&
    input.profile.emailVerified
  )
}

async function createUser(ctx: EndpointContext, email: string, input: Input) {
  const extra = (await input.provider.mapProfileToUser?.(input.profile)) ?? {}
  const user = await ctx.context.store.transaction(async (store) => {
    const created = await store.create<UserRow>('user', {
      ...extra,
      name: input.profile.name ?? email.split('@')[0] ?? email,
      email,
      emailVerified: input.profile.emailVerified,
      image: input.profile.image ?? null,
    })
    if (created)
      await store.create('account', {
        userId: created.id,
        providerId: input.provider.id,
        accountId: input.profile.id,
        ...(await newTokenColumns(ctx.context, input.tokens)),
      })
    return created
  })
  if (!user) throw new AuthwardError('FORBIDDEN', { message: 'Sign-up was blocked by a hook.' })
  await emitEvent(ctx, {
    type: 'user.created',
    userId: user.id,
    detail: { method: input.provider.id },
  })
  return user
}

/** What {@link userForProfile} takes. */
export type ProviderSignIn = Input

/**
 * Finds or creates the user for a provider sign-in, and stores the provider's tokens.
 * @throws AuthwardError EMAIL_NOT_FOUND, ACCOUNT_NOT_LINKED or SIGNUP_DISABLED
 */
export async function userForProfile(ctx: EndpointContext, input: Input): Promise<ProviderUser> {
  try {
    return await findOrCreate(ctx, input)
  } catch (error) {
    // Two callbacks for one new person can race. The loser finds what the winner saved.
    if (!isConflict(error)) throw error
    return findOrCreate(ctx, input)
  }
}

async function findOrCreate(ctx: EndpointContext, input: Input): Promise<ProviderUser> {
  const { store } = ctx.context
  const existing = await findProviderAccount(ctx, input.provider.id, input.profile.id)
  if (existing) {
    const user = await findUserById(store, existing.userId)
    if (!user) throw new AuthwardError('ACCOUNT_NOT_FOUND')
    if (!isNarrower(existing, input.tokens)) await updateTokens(ctx, existing, input.tokens)
    return { user, isNew: false }
  }
  if (!input.profile.email) throw new AuthwardError('EMAIL_NOT_FOUND')
  const email = normalizeEmail(input.profile.email)
  const byEmail = await findUserByEmail(store, email)
  if (byEmail) {
    if (!mayAutoLink(ctx, input)) throw new AuthwardError('ACCOUNT_NOT_LINKED')
    // Anyone can sign up with an address they don't own. Its owner, vouched for by the
    // provider, gets the account without whatever password or passkey the other person set.
    const user = byEmail.emailVerified ? byEmail : await claimUnverifiedUser(ctx, byEmail)
    await addAccount(ctx, user, input)
    return { user, isNew: false }
  }
  if (input.provider.disableSignUp) throw new AuthwardError('SIGNUP_DISABLED')
  return { user: await createUser(ctx, email, input), isNew: true }
}
