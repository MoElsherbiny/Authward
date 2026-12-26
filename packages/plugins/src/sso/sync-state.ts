import { type AuthContext, CHALLENGE_TTL } from '@authward/core'

/** Internal fact key carrying SSO membership sync data to `ssoGate.onSuccess`. */
export const SSO_SYNC_FACT: unique symbol = Symbol('authward.sso.sync')

/** Deferred SSO membership sync data, applied only after all sign-in gates approve. */
export interface SsoSignInSync {
  readonly connectionId: string
  readonly groups: readonly string[] | null
  readonly isNew: boolean
}

const MAX_PENDING_SYNC = 10_000
const pendingSyncs = new WeakMap<
  AuthContext,
  Map<string, { readonly sync: SsoSignInSync; readonly expiresAt: number }>
>()

/** Reads the SSO sync payload attached to `completeSignIn` facts, if present. */
export function readSync(facts: Readonly<Record<string | symbol, unknown>>): SsoSignInSync | null {
  const value = facts[SSO_SYNC_FACT]
  return value && typeof value === 'object' ? (value as SsoSignInSync) : null
}

/** Holds an SSO sync payload across a pending sign-in challenge (such as 2FA). */
export function savePendingSync(
  context: AuthContext,
  userId: string,
  method: string,
  sync: SsoSignInSync,
): void {
  let bucket = pendingSyncs.get(context)
  if (!bucket) {
    bucket = new Map()
    pendingSyncs.set(context, bucket)
  }
  const now = context.now().getTime()
  if (bucket.size >= MAX_PENDING_SYNC) {
    for (const [k, entry] of bucket) if (entry.expiresAt <= now) bucket.delete(k)
    const oldest = bucket.keys().next().value
    if (bucket.size >= MAX_PENDING_SYNC && oldest !== undefined) bucket.delete(oldest)
  }
  bucket.set(`${userId}:${method}`, { sync, expiresAt: now + CHALLENGE_TTL * 1000 })
}

/** Takes and removes any non-expired pending SSO sync payload for `(userId, method)`. */
export function takePendingSync(
  context: AuthContext,
  userId: string,
  method: string,
): SsoSignInSync | null {
  const bucket = pendingSyncs.get(context)
  const key = `${userId}:${method}`
  const entry = bucket?.get(key)
  if (!entry) return null
  bucket?.delete(key)
  return entry.expiresAt > context.now().getTime() ? entry.sync : null
}
