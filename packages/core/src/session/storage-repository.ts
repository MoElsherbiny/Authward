import { randomString } from '../crypto/random'
import type { Session } from '../domain/models'
import { reviveDates } from '../domain/public-record'
import type { ModelDefinition } from '../domain/schema'
import { createFieldMap } from '../storage/field-map'
import type { SecondaryStorage } from '../storage/secondary-storage'
import { type NewSession, newSessionRow, type SessionRepository } from './repository'

interface IndexEntry {
  readonly id: string
  readonly tokenHash: string
  readonly expiresAt: number
}

interface Stored {
  readonly session: Session
  /** The user's epoch when the session was made. See {@link StorageSessionRepository}. */
  readonly epoch: string | null
}

function revive(json: string | null, model: ModelDefinition): Stored | null {
  if (!json) return null
  const { epoch, ...raw } = JSON.parse(json) as Record<string, unknown>
  const session = reviveDates(model, raw) as unknown as Session
  return { session, epoch: typeof epoch === 'string' ? epoch : null }
}

function ttl(expiresAt: Date, now: Date): number {
  return Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000))
}

/** Settings for {@link storageSessionRepository}. */
export interface StorageRepositoryOptions {
  readonly storage: SecondaryStorage
  /** The session model, for the defaults and dates of extra fields. */
  readonly model: ModelDefinition
  readonly generateId: () => string
  readonly now: () => Date
  /** The most seconds any session can live. A user's epoch is kept at least this long. */
  readonly longestSession: number
}

/**
 * A session repository over secondary storage, with a way to store a copy as is.
 *
 * Plain key-value storage has no atomic lists, so parallel sign-ins can drop each other from
 * a user's index. Ending every session therefore never relies on the index: it changes the
 * user's epoch, and a session made under an earlier epoch is refused when it is read.
 */
export interface StorageSessionRepository extends SessionRepository {
  /** Stores a session as given, keeping its id. `epoch` is the value read before it was made. */
  put(session: Session, epoch: string | null): Promise<void>
  /** The user's current epoch, or `null` when their sessions were never ended together. */
  epochOf(userId: string): Promise<string | null>
}

/**
 * Keeps sessions in secondary storage under `session:<tokenHash>`, with an index of
 * each user's sessions. Keys expire with the session.
 */
export function storageSessionRepository(
  options: StorageRepositoryOptions,
): StorageSessionRepository {
  const { storage, now, model } = options
  const { withDefaults } = createFieldMap(model)
  const sessionKey = (tokenHash: string) => `authward:session:${tokenHash}`
  const idKey = (id: string) => `authward:session-id:${id}`
  const epochKey = (userId: string) => `authward:user-epoch:${userId}`
  const userKey = (userId: string) => `authward:user-sessions:${userId}`

  const readIndex = async (userId: string): Promise<IndexEntry[]> => {
    const json = await storage.get(userKey(userId))
    const entries = json ? (JSON.parse(json) as IndexEntry[]) : []
    return entries.filter((entry) => entry.expiresAt > now().getTime())
  }
  const writeIndex = async (userId: string, entries: IndexEntry[]) => {
    if (entries.length === 0) return storage.delete(userKey(userId))
    const latest = Math.max(...entries.map((entry) => entry.expiresAt))
    await storage.set(userKey(userId), JSON.stringify(entries), ttl(new Date(latest), now()))
  }
  const epochOf = async (userId: string): Promise<string | null> => storage.get(epochKey(userId))
  const readLive = async (tokenHash: string): Promise<Stored | null> => {
    const stored = revive(await storage.get(sessionKey(tokenHash)), model)
    if (!stored) return null
    const current = await epochOf(stored.session.userId)
    return current === null || current === stored.epoch ? stored : null
  }
  const save = async (session: Session, epoch: string | null) => {
    const seconds = ttl(session.expiresAt, now())
    const json = JSON.stringify({ ...session, epoch })
    await storage.set(sessionKey(session.tokenHash), json, seconds)
    await storage.set(idKey(session.id), session.tokenHash, seconds)
    const others = (await readIndex(session.userId)).filter((entry) => entry.id !== session.id)
    const entry = { id: session.id, tokenHash: session.tokenHash, expiresAt: +session.expiresAt }
    await writeIndex(session.userId, [...others, entry])
  }

  const change = async (session: Session, data: Readonly<Record<string, unknown>>) => {
    const stored = await readLive(session.tokenHash)
    if (!stored) return null
    const updated: Session = { ...stored.session, ...data, updatedAt: now() }
    await save(updated, stored.epoch)
    return updated
  }

  const repository: StorageSessionRepository = {
    put: save,
    epochOf,
    async create(data: NewSession) {
      const epoch = await epochOf(data.userId)
      const time = now()
      const session = withDefaults({
        ...newSessionRow(data),
        id: options.generateId(),
        createdAt: time,
        updatedAt: time,
      }) as unknown as Session
      await save(session, epoch)
      return session
    },
    findByTokenHash: async (tokenHash) => (await readLive(tokenHash))?.session ?? null,
    async findById(id) {
      const tokenHash = await storage.get(idKey(id))
      return tokenHash ? repository.findByTokenHash(tokenHash) : null
    },
    async listByUser(userId) {
      const sessions = await Promise.all(
        (await readIndex(userId)).map((entry) => repository.findByTokenHash(entry.tokenHash)),
      )
      return sessions
        .filter((session): session is Session => session !== null)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    },
    extend: (session, expiresAt) => change(session, { expiresAt }),
    update: (session, data) => change(session, data),
    async delete(session) {
      await storage.delete(sessionKey(session.tokenHash))
      await storage.delete(idKey(session.id))
      const rest = (await readIndex(session.userId)).filter((entry) => entry.id !== session.id)
      await writeIndex(session.userId, rest)
    },
    async deleteForUser(userId, keepId) {
      const sessions = await repository.listByUser(userId)
      const epoch = randomString(16)
      await storage.set(epochKey(userId), epoch, options.longestSession)
      const kept = sessions.find((session) => session.id === keepId)
      if (kept) await save(kept, epoch)
      const ended = sessions.filter((session) => session.id !== keepId)
      for (const session of ended) await repository.delete(session)
      return ended.length
    },
  }
  return repository
}
