import { describe, expect, it } from 'vitest'
import { fakeAdapter } from '../../test/fixtures/fake-adapter'
import { sessionModel } from '../../test/fixtures/session-model'
import { coreSchema } from '../domain/schema'
import type { ResolvedSessionOptions } from '../options/session-types'
import { createDataStore } from '../storage/data-store'
import { databaseSessionRepository } from './database-repository'
import { createSessionManager } from './session-manager'
import { hashToken } from './token'

const DAY = 86_400
const settings: ResolvedSessionOptions = {
  expiresIn: 7 * DAY,
  freshAge: 86_400,
  updateAge: DAY,
  maxLifetime: 30 * DAY,
  disableRefresh: false,
  cookieCache: { enabled: false, maxAge: 300 },
  storeInDatabase: true,
  bearer: false,
}

function setup(overrides: Partial<ResolvedSessionOptions> = {}) {
  let time = Date.UTC(2026, 0, 1)
  const adapter = fakeAdapter()
  const now = () => new Date(time)
  let id = 0
  const store = createDataStore({
    adapter,
    schema: coreSchema,
    generateId: () => `s${++id}`,
    now,
  })
  const manager = createSessionManager({
    model: sessionModel,
    repository: databaseSessionRepository(store),
    settings: { ...settings, ...overrides },
    now,
  })
  const advance = (seconds: number) => {
    time += seconds * 1000
  }
  return { manager, adapter, advance, now }
}

const meta = { ipAddress: '203.0.113.1', userAgent: 'test' }

describe('session manager', () => {
  it('stores only the token hash and finds the session by its token', async () => {
    // Arrange
    const { manager, adapter } = setup()

    // Act
    const { session, token } = await manager.create('u1', meta)
    const found = await manager.findByToken(token)

    // Assert
    const stored = adapter.tables.session?.[0]
    expect(stored?.tokenHash).toBe(await hashToken(token))
    expect(JSON.stringify(adapter.tables)).not.toContain(token)
    expect(found?.id).toBe(session.id)
    expect(session.expiresAt.getTime() - session.createdAt.getTime()).toBe(7 * DAY * 1000)
    expect(session.ipAddress).toBe('203.0.113.1')
  })

  it('refuses a wrong token and deletes an expired session', async () => {
    // Arrange
    const { manager, adapter, advance } = setup()
    const { token } = await manager.create('u1', meta)

    // Act
    const wrong = await manager.findByToken('nope')
    advance(7 * DAY)
    const expired = await manager.findByToken(token)

    // Assert
    expect(wrong).toBeNull()
    expect(expired).toBeNull()
    expect(adapter.tables.session).toHaveLength(0)
  })

  it('extends a session only once it is older than updateAge', async () => {
    // Arrange
    const { manager, advance } = setup()
    const { session } = await manager.create('u1', meta)

    // Act
    advance(DAY - 1)
    const early = await manager.refreshIfDue(session)
    advance(1)
    const due = await manager.refreshIfDue(session)

    // Assert
    expect(early.refreshed).toBe(false)
    expect(due.refreshed).toBe(true)
    expect(due.session.expiresAt.getTime()).toBe(session.expiresAt.getTime() + DAY * 1000)
  })

  it('stops extending at maxLifetime after sign-in, however often the session is used', async () => {
    // Arrange
    const { manager, advance } = setup({ maxLifetime: 10 * DAY })
    let { session } = await manager.create('u1', meta)
    const cap = session.createdAt.getTime() + 10 * DAY * 1000

    // Act
    for (let use = 0; use < 4; use++) {
      advance(2 * DAY)
      session = (await manager.refreshIfDue(session)).session
    }
    advance(DAY)
    const last = await manager.refreshIfDue(session)

    // Assert
    expect(session.expiresAt.getTime()).toBe(cap)
    expect(last.refreshed).toBe(false)
  })

  it('never extends when refresh is turned off', async () => {
    // Arrange
    const { manager, advance } = setup({ disableRefresh: true })
    const { session } = await manager.create('u1', meta)
    advance(3 * DAY)

    // Act
    const result = await manager.refreshIfDue(session)

    // Assert
    expect(result).toEqual({ session, refreshed: false })
  })

  it('lists, revokes others and rotates sessions', async () => {
    // Arrange
    const { manager } = setup()
    const first = await manager.create('u1', meta)
    const second = await manager.create('u1', meta)
    await manager.create('u2', meta)

    // Act
    const listed = await manager.listForUser('u1')
    const revoked = await manager.revokeForUser('u1', first.session.id)
    const rotated = await manager.rotate(first.session, meta)

    // Assert
    expect(listed.map((s) => s.id).sort()).toEqual([first.session.id, second.session.id].sort())
    expect(revoked).toBe(1)
    expect(await manager.findByToken(first.token)).toBeNull()
    expect(await manager.findByToken(second.token)).toBeNull()
    expect((await manager.findByToken(rotated.token))?.userId).toBe('u1')
    expect(await manager.listForUser('u2')).toHaveLength(1)
  })

  it('finds a live session by id but not an expired one', async () => {
    // Arrange
    const { manager, advance } = setup()
    const { session } = await manager.create('u1', meta)

    // Act
    const live = await manager.findById(session.id)
    advance(8 * DAY)
    const expired = await manager.findById(session.id)

    // Assert
    expect(live?.id).toBe(session.id)
    expect(expired).toBeNull()
  })

  it('makes a shorter session on request and never extends or lengthens it', async () => {
    // Arrange
    const { manager, advance, now } = setup()
    const { session } = await manager.create('u1', meta, { expiresIn: 3600 })

    // Act
    advance(1800)
    const refreshed = await manager.refreshIfDue(session)
    const rotated = await manager.rotate(session, meta)

    // Assert
    expect(session.expiresAt.getTime() - now().getTime()).toBe(1800 * 1000)
    expect(refreshed.refreshed).toBe(false)
    expect(rotated.session.expiresAt.getTime()).toBe(session.expiresAt.getTime())
  })

  it('keeps a requested lifetime between a minute and expiresIn', async () => {
    // Arrange
    const { manager, now } = setup()

    // Act
    const short = await manager.create('u1', meta, { expiresIn: 5 })
    const long = await manager.create('u1', meta, { expiresIn: 30 * DAY })

    // Assert
    expect(short.session.expiresAt.getTime() - now().getTime()).toBe(60 * 1000)
    expect(long.session.expiresAt.getTime() - now().getTime()).toBe(7 * DAY * 1000)
  })
})
