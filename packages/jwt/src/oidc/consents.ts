import { type AuthContext, isAuthwardError } from '@authward/core'
import type { ConsentRow } from './rows'
import { CONSENTS } from './schema'

/** Tries before giving up on a consent other requests keep changing. */
const MAX_TRIES = 10

/** Who agreed, for which app and API. */
export interface ConsentKey {
  readonly userId: string
  readonly clientId: string
  readonly resource: string | null
}

const where = (key: ConsentKey) => [
  { field: 'userId', value: key.userId },
  { field: 'clientId', value: key.clientId },
  { field: 'resource', value: key.resource ?? '' },
]

/** Whether the user agreed to every scope, for this app and this API. */
export async function hasConsent(
  context: AuthContext,
  key: ConsentKey,
  scopes: readonly string[],
): Promise<boolean> {
  const consent = await context.store.findOne<ConsentRow>(CONSENTS, where(key))
  return consent !== null && scopes.every((scope) => consent.scopes.includes(scope))
}

async function tryCreate(
  context: AuthContext,
  key: ConsentKey,
  scopes: readonly string[],
): Promise<boolean> {
  try {
    await context.store.create(CONSENTS, {
      ...key,
      resource: key.resource ?? '',
      scopes,
      revision: 0,
    })
    return true
  } catch (error) {
    if (isAuthwardError(error) && error.code === 'CONFLICT') return false
    throw error
  }
}

/** Records consent, adding these scopes to any the user agreed to before. */
export async function saveConsent(
  context: AuthContext,
  key: ConsentKey,
  scopes: readonly string[],
): Promise<void> {
  for (let round = 0; round < MAX_TRIES; round++) {
    const existing = await context.store.findOne<ConsentRow>(CONSENTS, where(key))
    if (!existing) {
      if (await tryCreate(context, key, scopes)) return
      continue
    }
    const merged = [...new Set([...existing.scopes, ...scopes])]
    if (merged.length === existing.scopes.length) return
    const changed = await context.store.updateMany(
      CONSENTS,
      [
        { field: 'id', value: existing.id },
        { field: 'revision', value: existing.revision },
      ],
      { scopes: merged, revision: existing.revision + 1 },
    )
    if (changed > 0) return
  }
}
