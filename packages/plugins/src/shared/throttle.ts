import { type AuthContext, isAuthwardError, keyedHash } from '@authward/core'

const MODEL = 'verification'
/** Each round either counts, refuses, or loses a race for a new window to a caller that won. */
const MAX_ROUNDS = 8

type Conditions = { field: string; value: unknown; operator?: 'gt' | 'lt' | 'lte' }[]

/**
 * Where a key's count is kept. Keys hold user ids, phone numbers and emails, so only a keyed
 * hash is stored: a leaked table names nobody, and nothing is left to erase with an account.
 */
const identifierOf = async (context: AuthContext, key: string): Promise<string> =>
  `budget:${await keyedHash(context, 'budget', key)}`

/** How much of a key's budget is used in its current window. */
export async function usedBudget(context: AuthContext, key: string): Promise<number> {
  const row = await context.store.findOne<{ attempts?: number | null }>(MODEL, [
    { field: 'identifier', value: await identifierOf(context, key) },
    { field: 'expiresAt', operator: 'gt', value: context.now() },
  ])
  return row?.attempts ?? 0
}

/** Starts a new window with one use. Returns false when another request started it first. */
async function startWindow(
  context: AuthContext,
  identifier: string,
  expiresAt: Date,
): Promise<boolean> {
  try {
    await context.store.create(MODEL, {
      identifier,
      valueHash: identifier,
      expiresAt,
      attempts: 1,
    })
    return true
  } catch (error) {
    if (isAuthwardError(error) && error.code === 'CONFLICT') return false
    throw error
  }
}

/**
 * Counts an action for one key, such as codes sent to one phone number, in a fixed window.
 * Uses the `verification` table with the `attempts` column from `otpSchema`. The count moves
 * in one atomic step, so parallel requests cannot pass `max` together.
 * @returns false when the key has used up its `max` for this window
 */
export async function takeFromBudget(
  context: AuthContext,
  key: string,
  max: number,
  windowSeconds: number,
): Promise<boolean> {
  if (max <= 0) return false
  const identifier = await identifierOf(context, key)
  const mine: Conditions = [{ field: 'identifier', value: identifier }]
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const now = context.now()
    const live: Conditions = [...mine, { field: 'expiresAt', operator: 'gt', value: now }]
    const free: Conditions = [...live, { field: 'attempts', operator: 'lt', value: max }]
    if ((await context.store.increment(MODEL, free, 'attempts', 1)) > 0) return true
    if (await context.store.findOne(MODEL, live)) return false
    await context.store.deleteMany(MODEL, [
      ...mine,
      { field: 'expiresAt', operator: 'lte', value: now },
    ])
    const expiresAt = new Date(now.getTime() + windowSeconds * 1000)
    if (await startWindow(context, identifier, expiresAt)) return true
  }
  return false
}

/** Seconds the hourly budgets of codes and links cover. */
export const HOUR = 3600

/**
 * Counts one message to an email address in the last hour. It counts the same whether or not
 * the address has an account.
 */
export function takeEmailBudget(
  context: AuthContext,
  kind: string,
  email: string,
  max: number,
): Promise<boolean> {
  return takeFromBudget(context, `${kind}:${email}`, max, HOUR)
}
