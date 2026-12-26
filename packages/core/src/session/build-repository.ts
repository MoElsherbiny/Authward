import { randomString } from '../crypto/random'
import type { ModelDefinition } from '../domain/schema'
import type { ResolvedOptions } from '../options/types'
import type { DataStore } from '../storage/data-store'
import { combinedSessionRepository } from './combined-repository'
import { databaseSessionRepository } from './database-repository'
import type { SessionRepository } from './repository'
import { storageSessionRepository } from './storage-repository'

/**
 * Picks where sessions live: the database by default, secondary storage when it is
 * set, or both when `storeSessionInDatabase` is also true.
 */
export function buildSessionRepository(
  resolved: ResolvedOptions,
  store: DataStore,
  model: ModelDefinition,
  generateId: (() => string) | undefined,
  now: () => Date,
): SessionRepository {
  const database = databaseSessionRepository(store)
  if (!resolved.secondaryStorage) return database
  const storage = storageSessionRepository({
    storage: resolved.secondaryStorage,
    model,
    generateId: generateId ?? (() => randomString(32)),
    now,
    longestSession: resolved.session.maxLifetime + resolved.session.expiresIn,
  })
  return resolved.session.storeInDatabase ? combinedSessionRepository(storage, database) : storage
}
