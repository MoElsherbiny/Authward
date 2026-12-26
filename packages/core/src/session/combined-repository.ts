import type { SessionRepository } from './repository'
import type { StorageSessionRepository } from './storage-repository'

/**
 * Writes sessions to the database and copies them to secondary storage, and reads
 * from storage first. Used when `secondaryStorage` is set and `storeSessionInDatabase`
 * is true. The database stays the source of truth for listing.
 */
export function combinedSessionRepository(
  storage: StorageSessionRepository,
  database: SessionRepository,
): SessionRepository {
  return {
    async create(data) {
      const epoch = await storage.epochOf(data.userId)
      const session = await database.create(data)
      await storage.put(session, epoch)
      return session
    },
    findByTokenHash: async (hash) =>
      (await storage.findByTokenHash(hash)) ?? database.findByTokenHash(hash),
    findById: async (id) => (await storage.findById(id)) ?? database.findById(id),
    listByUser: (userId) => database.listByUser(userId),
    async extend(session, expiresAt) {
      // Read first, so a revoke that lands in between makes this copy stale, not live.
      const epoch = await storage.epochOf(session.userId)
      const updated = await database.extend(session, expiresAt)
      if (updated) await storage.put(updated, epoch)
      return updated
    },
    async update(session, data) {
      const epoch = await storage.epochOf(session.userId)
      const updated = await database.update(session, data)
      if (updated) await storage.put(updated, epoch)
      return updated
    },
    async delete(session) {
      await storage.delete(session)
      await database.delete(session)
    },
    async deleteForUser(userId, keepId) {
      await storage.deleteForUser(userId, keepId)
      return database.deleteForUser(userId, keepId)
    },
  }
}
