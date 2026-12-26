import {
  AuthwardError,
  type EndpointContext,
  emitEvent,
  removeCredentials,
  type User,
} from '@authward/core'
import type { ResolvedPhoneNumber } from './types'

/** A user row with the phone fields this plugin adds. */
export type PhoneUser = User & {
  readonly phoneNumber?: string | null
  readonly phoneNumberVerified?: boolean | null
} & Record<string, unknown>

/** The user with this number, or null. */
export function findUserByPhone(ctx: EndpointContext, number: string): Promise<PhoneUser | null> {
  return ctx.context.store.findOne<PhoneUser>('user', [{ field: 'phoneNumber', value: number }])
}

/** Marks the number verified on this user. */
export async function markVerified(
  ctx: EndpointContext,
  user: PhoneUser,
  number: string,
): Promise<PhoneUser> {
  if (user.phoneNumber === number && user.phoneNumberVerified) return user
  const updated = await ctx.context.store.update<PhoneUser>(
    'user',
    [{ field: 'id', value: user.id }],
    { phoneNumber: number, phoneNumberVerified: true },
  )
  await emitEvent(ctx, { type: 'phone-number.verified', userId: user.id })
  return updated ?? user
}

/**
 * The user for a verified number: the one who has it, or a new one when
 * `signUpOnVerification` is set.
 * @throws SIGNUP_DISABLED when nobody has the number and sign-up is off
 */
export async function userForVerifiedNumber(
  ctx: EndpointContext,
  settings: ResolvedPhoneNumber,
  number: string,
): Promise<PhoneUser> {
  const existing = await findUserByPhone(ctx, number)
  if (existing) {
    if (existing.phoneNumberVerified === true) return existing
    const owned = (await removeCredentials(ctx, existing, 'phone-proven', {
      phoneNumber: number,
      phoneNumberVerified: true,
    })) as PhoneUser
    await emitEvent(ctx, { type: 'phone-number.verified', userId: existing.id })
    return owned
  }
  const signUp = settings.options.signUpOnVerification
  if (!signUp) throw new AuthwardError('SIGNUP_DISABLED')
  const user = await ctx.context.store.create<PhoneUser>('user', {
    name: signUp.getTempName?.(number) ?? number,
    email: signUp.getTempEmail(number).toLowerCase(),
    emailVerified: false,
    image: null,
    phoneNumber: number,
    phoneNumberVerified: true,
  })
  if (!user) throw new AuthwardError('INTERNAL_ERROR')
  await emitEvent(ctx, {
    type: 'user.created',
    userId: user.id,
    detail: { method: 'phone-number' },
  })
  return user
}
