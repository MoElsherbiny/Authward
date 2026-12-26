import { describe, expect, it } from 'vitest'
import { fakeAdapter } from '../../test/fixtures/fake-adapter'
import { fakeStorage } from '../../test/fixtures/fake-storage'
import { sessionModel } from '../../test/fixtures/session-model'
import { coreSchema } from '../domain/schema'
import { createDataStore } from '../storage/data-store'
import { combinedSessionRepository } from './combined-repository'
import { databaseSessionRepository } from './database-repository'
import { storageSessionRepository } from './storage-repository'

const HOUR = 3_600_000

function setup() {
  let time = Date.UTC(2026, 0, 1)
  const now = () => new Date(time)
  const storage = fakeStorage(() => time)
  let id = 0
  const repo = storageSessionRepository({
    model: sessionModel,
    storage,
    generateId: () => `id${++id}`,
    now,
    longestSession: 40 * 86_400,
  })
  const advance = (ms: number) => {
    time += ms
  }
  const data = (userId: string, tokenHash: string, hours = 24) => ({
    userId,
    tokenHash,
    expiresAt: new Date(time + hours * HOUR),
    ipAddress: null,
    userAgent: null,
  })
  return { repo, storage, advance, data, now }
}

describe('storage session repository', () => {
  it('stores, finds and lists sessions with dates intact', async () => {
    // Arrange
    const { repo, data, advance } = setup()
    const first = await repo.create(data('u1', 'h1'))
    advance(1000)
    const second = await repo.create(data('u1', 'h2'))

    // Act
    const byHash = await repo.findByTokenHash('h1')
    const byId = await repo.findById(second.id)
    const listed = await repo.listByUser('u1')

    // Assert
    expect(byHash).toEqual(first)
    expect(byHash?.expiresAt).toBeInstanceOf(Date)
    expect(byId?.tokenHash).toBe('h2')
    expect(listed.map((s) => s.id)).toEqual([second.id, first.id])
  })

  it('lets keys expire with the session', async () => {
    // Arrange
    const { repo, data, advance, storage } = setup()
    await repo.create(data('u1', 'h1', 1))

    // Act
    advance(HOUR + 1000)

    // Assert
    expect(await repo.findByTokenHash('h1')).toBeNull()
    expect(await repo.listByUser('u1')).toEqual([])
    expect(storage.entries.get('authward:session:h1')).toBeDefined()
  })

  it('extends and deletes, keeping the user index right', async () => {
    // Arrange
    const { repo, data, storage } = setup()
    const one = await repo.create(data('u1', 'h1'))
    const two = await repo.create(data('u1', 'h2'))
    const later = new Date(one.expiresAt.getTime() + 24 * HOUR)

    // Act
    const extended = await repo.extend(one, later)
    await repo.delete(two)
    await repo.delete(one)
    const missing = await repo.extend(one, later)

    // Assert
    expect(extended?.expiresAt).toEqual(later)
    expect(missing).toBeNull()
    expect(await repo.listByUser('u1')).toEqual([])
    expect(storage.entries.has('authward:user-sessions:u1')).toBe(false)
  })
})

describe('combined session repository', () => {
  it('writes to both, reads storage first and falls back to the database', async () => {
    // Arrange
    const { repo: storageRepo, data, storage, now } = setup()
    const adapter = fakeAdapter()
    let id = 0
    const store = createDataStore({
      adapter,
      schema: coreSchema,
      generateId: () => `db${++id}`,
      now,
    })
    const repo = combinedSessionRepository(storageRepo, databaseSessionRepository(store))
    const session = await repo.create(data('u1', 'h1'))

    // Act
    const cached = await repo.findByTokenHash('h1')
    storage.entries.clear()
    const fromDatabase = await repo.findById(session.id)
    const extended = await repo.extend(session, new Date(session.expiresAt.getTime() + HOUR))
    await repo.delete(session)

    // Assert
    expect(cached?.id).toBe('db1')
    expect(fromDatabase?.id).toBe('db1')
    expect(await storageRepo.findByTokenHash('h1')).toBeNull()
    expect(extended).not.toBeNull()
    expect(await repo.listByUser('u1')).toEqual([])
    expect(adapter.tables.session).toHaveLength(0)
  })
})
