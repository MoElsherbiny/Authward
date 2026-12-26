import { keyedHash } from '../crypto/sealed'
import { AuthwardError } from '../domain/errors'
import type { AuthContext } from '../services/context'
import type { DataStore } from '../storage/data-store'
import { type LockoutStore, lockoutStoreFor } from './lockout-store'

const stores = new WeakMap<DataStore, LockoutStore>()

function storeOf(context: AuthContext): LockoutStore {
  const existing = stores.get(context.store)
  if (existing) return existing
  const created = lockoutStoreFor(
    context.resolved.rateLimit.storage,
    context.store,
    context.resolved.secondaryStorage,
  )
  stores.set(context.store, created)
  return created
}

/** The key holds a keyed hash, so stored counts never reveal an email or phone number. */
async function keyFor(context: AuthContext, identifier: string, source?: string): Promise<string> {
  const hash = await keyedHash(context, 'lockout', identifier.trim().toLowerCase())
  return `lockout:${hash}${source ? `:${source}` : ''}`
}

/**
 * Counts one password sign-in try before the password is checked, in one atomic step, and
 * refuses it once `maxFailures` tries are used inside `window`. Counting first means
 * parallel guesses can't all pass on the same count. The try that uses the last one
 * locks the identifier for `duration`; a correct password clears the count and the lock.
 * The answer is the same whether or not the identifier has an account.
 * @param source counts tries from one place on their own, such as a device or a network
 * @param times raises the limit, for a count that many places share
 * @returns whether this was the last try before the lock
 * @throws AuthwardError TOO_MANY_REQUESTS while locked
 */
export async function claimSignInAttempt(
  context: AuthContext,
  identifier: string,
  source?: string,
  times = 1,
): Promise<boolean> {
  const settings = context.resolved.emailAndPassword.lockout
  if (!settings) return false
  const now = context.now().getTime()
  const key = await keyFor(context, identifier, source)
  const store = storeOf(context)
  const limit = settings.maxFailures * times
  const state = await store.claim(key, now, settings.window)
  if (state.count > limit)
    throw new AuthwardError('TOO_MANY_REQUESTS', {
      message: 'Too many failed sign-ins. Try again later or reset your password.',
    })
  const last = state.count === limit
  if (last) await store.lock(key, now + settings.duration * 1000, now)
  return last
}

/** Clears the count after a successful sign-in or a password reset. */
export async function clearFailedSignIns(
  context: AuthContext,
  identifier: string,
  source?: string,
): Promise<void> {
  const settings = context.resolved.emailAndPassword.lockout
  if (!settings) return
  const now = context.now().getTime()
  await storeOf(context).clear(await keyFor(context, identifier, source), now, settings.window)
}

const EMAIL_WINDOW = 15 * 60
const EMAILS_PER_WINDOW = 5

/**
 * Counts one email asked for by someone who is not signed in, whatever address they come from.
 * The caller answers the same either way, so a refusal reveals nothing.
 * @returns false once five were asked for in 15 minutes
 */
export async function mayEmail(
  context: AuthContext,
  purpose: string,
  email: string,
): Promise<boolean> {
  if (!context.resolved.rateLimit.enabled) return true
  const key = await keyFor(context, `${purpose}:${email}`)
  const state = await storeOf(context).claim(key, context.now().getTime(), EMAIL_WINDOW)
  return state.count <= EMAILS_PER_WINDOW
}
