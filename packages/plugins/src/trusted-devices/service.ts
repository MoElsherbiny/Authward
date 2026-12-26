import {
  type AuthContext,
  AuthwardError,
  type CookieContext,
  findCredentialAccount,
  hashToken,
} from '@authward/core'
import { newDeviceToken, readDeviceToken, setDeviceCookie } from './cookie'
import type {
  ResolvedTrustedDevices,
  TrustedDevice,
  TrustedDeviceRow,
  TrustedDevicesOptions,
} from './types'

const DAY = 86_400_000
const MODEL = 'trustedDevice'

/** Fills in defaults and validates numeric bounds. */
export function resolveTrustedDevices(options: TrustedDevicesOptions): ResolvedTrustedDevices {
  const days = options.days ?? 30
  if (!Number.isInteger(days) || days < 1 || days > 365)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'trustedDevices: days must be a whole number from 1 to 365.',
    })
  const maxPerUser = options.maxPerUser ?? 10
  if (!Number.isInteger(maxPerUser) || maxPerUser < 1 || maxPerUser > 100)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'trustedDevices: maxPerUser must be a whole number from 1 to 100.',
    })
  return { days, maxPerUser }
}

const byUser = (userId: string): { field: string; value: string }[] => [
  { field: 'userId', value: userId },
]

/** The part of a user row that decides whether a device is still trusted. */
export interface DeviceOwner {
  readonly id: string
  readonly email: string
  readonly phoneNumber?: string | null
  readonly [key: string]: unknown
}

/**
 * A hash of how the user signs in right now: password, email, verified phone and second factor.
 * A device keeps the one it was trusted under, so changing any of them ends the trust when the
 * device is next read, even if the event that should have deleted its row was lost.
 */
async function securityStamp(context: AuthContext, user: DeviceOwner): Promise<string> {
  const { store, schema } = context
  const account = await findCredentialAccount(store, user.id)
  const factor = schema.twoFactor
    ? await store.findOne<{ id: string; secret: string | null; totpConfirmedAt: Date | null }>(
        'twoFactor',
        byUser(user.id),
      )
    : null
  const phone =
    schema.user?.fields.phoneNumber && typeof user.phoneNumber === 'string'
      ? user.phoneNumber
      : null
  const state = [
    user.email,
    phone,
    account?.passwordHash ?? null,
    factor ? [factor.id, factor.secret, factor.totpConfirmedAt?.getTime() ?? null] : null,
  ]
  return hashToken(JSON.stringify(state))
}

/** The user's devices, newest first. */
function devicesOf(context: AuthContext, userId: string): Promise<TrustedDeviceRow[]> {
  return context.store.findMany<TrustedDeviceRow>(MODEL, {
    where: byUser(userId),
    sortBy: { field: 'createdAt', direction: 'desc' },
  })
}

/** The user's devices that are still trusted, newest first. */
export async function liveDevicesOf(
  context: AuthContext,
  user: DeviceOwner,
): Promise<TrustedDeviceRow[]> {
  const now = context.now().getTime()
  const stamp = await securityStamp(context, user)
  const rows = await devicesOf(context, user.id)
  return rows.filter((row) => row.expiresAt.getTime() > now && row.securityStamp === stamp)
}

/**
 * The device row this request's cookie points to, when it belongs to the user, has not expired
 * and was trusted under the user's current password and second factor.
 */
export async function currentDevice(
  ctx: CookieContext,
  user: DeviceOwner,
): Promise<TrustedDeviceRow | null> {
  const token = await readDeviceToken(ctx)
  if (!token) return null
  const row = await ctx.context.store.findOne<TrustedDeviceRow>(MODEL, [
    { field: 'tokenHash', value: await hashToken(token) },
  ])
  if (!row || row.userId !== user.id) return null
  if (row.expiresAt.getTime() <= ctx.context.now().getTime()) return null
  return row.securityStamp === (await securityStamp(ctx.context, user)) ? row : null
}

/** Trusts this device for the user: stores its row, sets its cookie and drops the oldest. */
export async function trustDevice(
  ctx: CookieContext,
  settings: ResolvedTrustedDevices,
  user: DeviceOwner,
  device: { ipAddress: string | null; userAgent: string | null },
): Promise<TrustedDeviceRow | null> {
  const token = newDeviceToken()
  const now = ctx.context.now()
  const row = await ctx.context.store.create<TrustedDeviceRow>(MODEL, {
    ...device,
    userId: user.id,
    tokenHash: await hashToken(token),
    securityStamp: await securityStamp(ctx.context, user),
    lastUsedAt: now,
    expiresAt: new Date(now.getTime() + settings.days * DAY),
  })
  await setDeviceCookie(ctx, token, settings.days * 86_400)
  const extra = (await devicesOf(ctx.context, user.id)).slice(settings.maxPerUser)
  for (const old of extra) await deleteDevice(ctx.context, old.id)
  return row
}

/** Notes that a trusted device was used again. */
export async function touchDevice(context: AuthContext, id: string): Promise<void> {
  await context.store.update(MODEL, [{ field: 'id', value: id }], { lastUsedAt: context.now() })
}

/** Deletes one device. */
export async function deleteDevice(context: AuthContext, id: string): Promise<void> {
  await context.store.delete(MODEL, [{ field: 'id', value: id }])
}

/** Deletes every device of a user. Returns how many there were. */
export function deleteDevicesOf(context: AuthContext, userId: string): Promise<number> {
  return context.store.deleteMany(MODEL, byUser(userId))
}

/** A row as the API shows it, without the token hash. */
export function toPublic(row: TrustedDeviceRow, currentId: string | null): TrustedDevice {
  return {
    id: row.id,
    userAgent: row.userAgent,
    ipAddress: row.ipAddress,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    current: row.id === currentId,
  }
}
