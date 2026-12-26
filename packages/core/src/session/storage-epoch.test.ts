import { describe, expect, it } from 'vitest'
import { fakeStorage } from '../../test/fixtures/fake-storage'
import { sessionModel } from '../../test/fixtures/session-model'
import { storageSessionRepository } from './storage-repository'

const HOUR = 3_600_000

function setup() {
  const time = Date.UTC(2026, 0, 1)
  let id = 0
  const repo = storageSessionRepository({
    model: sessionModel,
    storage: fakeStorage(() => time),
    generateId: () => `id${++id}`,
    now: () => new Date(time),
    longestSession: 40 * 86_400,
  })
  const create = (tokenHash: string) =>
    repo.create({
      userId: 'u1',
      tokenHash,
      expiresAt: new Date(time + HOUR),
      ipAddress: null,
      userAgent: null,
    })
  return { repo, create }
}

const HASHES = ['a', 'b', 'c', 'd', 'e', 'f']
const live = async (repo: ReturnType<typeof setup>['repo'], hashes: string[]) =>
  (await Promise.all(hashes.map((h) => repo.findByTokenHash(h)))).filter((s) => s !== null)

describe('ending every session in secondary storage', () => {
  it('ends sessions that parallel sign-ins dropped from the index', async () => {
    // Arrange
    const { repo, create } = setup()
    await Promise.all(HASHES.map(create))
    const listed = await repo.listByUser('u1')

    // Act
    await repo.deleteForUser('u1')

    // Assert
    expect(listed.length).toBeLessThan(HASHES.length)
    expect(await live(repo, HASHES)).toEqual([])
  })

  it('keeps the chosen session and lets the user sign in again', async () => {
    // Arrange
    const { repo, create } = setup()
    const kept = await create('kept')
    await create('other')

    // Act
    const ended = await repo.deleteForUser('u1', kept.id)
    await create('new')

    // Assert
    expect(ended).toBe(1)
    expect((await live(repo, ['kept', 'other', 'new'])).map((s) => s.tokenHash)).toEqual([
      'kept',
      'new',
    ])
  })

  it('cannot bring an ended session back by extending it', async () => {
    // Arrange
    const { repo, create } = setup()
    const session = await create('a')
    await repo.deleteForUser('u1')

    // Act
    const extended = await repo.extend(session, new Date(session.expiresAt.getTime() + HOUR))

    // Assert
    expect(extended).toBeNull()
    expect(await live(repo, ['a'])).toEqual([])
  })
})
