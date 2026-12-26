import type { AuthContext } from '@authward/core'
import { cutOff } from './clients'
import type { OidcClientRow } from './rows'
import { CLIENTS } from './schema'
import type { ResolvedOidc } from './types'

const DAY = 86_400_000
/** A self-registered app that gets no tokens within this time is dropped. */
const UNUSED_LIFETIME = DAY
/** How long one is kept after it was last used, beyond the life of its refresh tokens. */
const KEEP_AFTER_USE = 30 * DAY

/** When a client that registers itself now is dropped, unless someone uses it. */
export function firstExpiry(context: AuthContext): Date {
  return new Date(context.now().getTime() + UNUSED_LIFETIME)
}

/** Puts off the end of a self-registered client that was just used, at most once a day. */
export async function keepRegistration(
  context: AuthContext,
  settings: ResolvedOidc,
  client: OidcClientRow,
): Promise<void> {
  if (client.origin !== 'dynamic') return
  const ends = context.now().getTime() + settings.refreshTokenExpiresIn * 1000 + KEEP_AFTER_USE
  if (client.expiresAt && ends - client.expiresAt.getTime() < DAY) return
  await context.store.updateMany(CLIENTS, [{ field: 'id', value: client.id }], {
    expiresAt: new Date(ends),
  })
}

async function drop(context: AuthContext, row: OidcClientRow): Promise<void> {
  await cutOff(context, row.clientId)
  await context.store.deleteMany(CLIENTS, [{ field: 'id', value: row.id }])
}

/**
 * Makes room for one more self-registered client: those that ran out go, and when the table is
 * still full, the oldest one nobody ever used. So a flood of registrations can only push out
 * other unused ones, never stop new apps for good.
 * @returns false when every one of them is in use
 */
export async function makeRoom(context: AuthContext, settings: ResolvedOidc): Promise<boolean> {
  const own = { field: 'origin', value: 'dynamic' }
  const now = context.now()
  const oldest = await context.store.findMany<OidcClientRow>(CLIENTS, {
    where: [own, { field: 'expiresAt', value: firstExpiry(context), operator: 'lte' }],
    sortBy: { field: 'expiresAt', direction: 'asc' },
    limit: 50,
  })
  const over = oldest.filter((row) => row.expiresAt && row.expiresAt <= now)
  for (const row of over) await drop(context, row)
  if ((await context.store.count(CLIENTS, [own])) < settings.maximumClients) return true
  const unused = oldest[over.length]
  if (!unused) return false
  await drop(context, unused)
  return true
}
