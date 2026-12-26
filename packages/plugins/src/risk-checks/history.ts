import { type AuthContext, randomBytes, type Where } from '@authward/core'
import type { GeoPoint, ResolvedRiskChecks, RiskEventRow } from './types'

const MODEL = 'riskEvent'

/** A row to store. The database fills in the rest. */
export type NewRiskEvent = Pick<
  RiskEventRow,
  'userId' | 'kind' | 'deviceHash' | 'ipAddress' | 'country' | 'latitude' | 'longitude'
>

/** What the score needs from the user's past. */
export interface History {
  readonly hasHistory: boolean
  readonly devices: ReadonlySet<string>
  readonly countries: ReadonlySet<string>
  readonly last: { readonly geo: GeoPoint; readonly at: Date } | null
  readonly failures: number
}

const ofKind = (userId: string, kind: RiskEventRow['kind']): Where[] => [
  { field: 'userId', value: userId },
  { field: 'kind', value: kind },
]

const located = (row: RiskEventRow): boolean => row.latitude !== null && row.longitude !== null

/** Reads the user's recent sign-ins and failed passwords. */
export async function readHistory(
  context: AuthContext,
  settings: ResolvedRiskChecks,
  userId: string,
): Promise<History> {
  const since = new Date(context.now().getTime() - settings.failureWindow * 1000)
  const [successes, failures] = await Promise.all([
    context.store.findMany<RiskEventRow>(MODEL, {
      where: ofKind(userId, 'success'),
      sortBy: { field: 'createdAt', direction: 'desc' },
      limit: settings.historySize,
    }),
    context.store.count(MODEL, [
      ...ofKind(userId, 'failure'),
      { field: 'createdAt', operator: 'gt', value: since },
    ]),
  ])
  const lastLocated = successes.find(located)
  return {
    hasHistory: successes.some((row) => row.deviceHash !== null),
    devices: new Set(successes.flatMap((row) => (row.deviceHash ? [row.deviceHash] : []))),
    countries: new Set(successes.flatMap((row) => (row.country ? [row.country] : []))),
    last: lastLocated ? { geo: lastLocated, at: lastLocated.createdAt } : null,
    failures,
  }
}

/** One write in this many also cleans up, so most sign-ins skip two round trips. */
const PRUNE_ONE_IN = 8

const isPruneTurn = (): boolean => (randomBytes(1)[0] ?? 0) % PRUNE_ONE_IN === 0

/**
 * Stores a sign-in or a failed password, and now and then deletes all but the newest rows of
 * that kind. The score never reads more than those, so a few extra ones change nothing. Each
 * kind has its own limit: otherwise an attacker could push out the user's real sign-ins with
 * wrong passwords, and nothing would look new any more.
 */
export async function record(
  context: AuthContext,
  settings: ResolvedRiskChecks,
  row: NewRiskEvent,
): Promise<void> {
  await context.store.create(MODEL, { ...row })
  if (!isPruneTurn()) return
  const old = await context.store.findMany<RiskEventRow>(MODEL, {
    where: ofKind(row.userId, row.kind),
    sortBy: { field: 'createdAt', direction: 'desc' },
    offset: settings.historySize,
  })
  if (old.length > 0)
    await context.store.deleteMany(MODEL, [
      { field: 'id', operator: 'in', value: old.map((stale) => stale.id) },
    ])
}

/** Forgets failed passwords once the user signs in, so they stop adding to the score. */
export async function clearFailures(context: AuthContext, userId: string): Promise<void> {
  await context.store.deleteMany(MODEL, ofKind(userId, 'failure'))
}

/** Deletes every row of a user. */
export async function forget(context: AuthContext, userId: string): Promise<void> {
  await context.store.deleteMany(MODEL, [{ field: 'userId', value: userId }])
}
