import type { AuthOptions } from '@authward/core'
import { memoryStorage } from '@authward/memory'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InactiveNotice, PrivacyOptions } from '../../src/privacy/types'
import { PASSWORD } from '../fixtures/harness'
import { privacyAuth } from './fixture'

const DAY = 86_400_000

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

const pass = (days: number) => vi.setSystemTime(Date.now() + days * DAY)

/** Ada, 31 days idle by default, with notices captured. */
async function setup(
  options: PrivacyOptions = {},
  extra: Omit<Partial<AuthOptions>, 'plugins'> = {},
) {
  const notices: InactiveNotice[] = []
  const app = privacyAuth(
    { inactiveUserDays: 30, sendInactiveNotice: (data) => void notices.push(data), ...options },
    extra,
  )
  const { browser, id } = await app.ada([])
  const { store } = await app.auth.$context
  await store.deleteMany('apiKey', [])
  const run = (dryRun = false) => app.auth.api.runPrivacyRetention({ body: { dryRun } })
  const exists = async () => (await store.count('user', [{ field: 'id', value: id }])) === 1
  return { ...app, browser, id, store, notices, run, exists }
}

describe('privacy retention', () => {
  it('warns first, deletes after the notice period, and previews both', async () => {
    // Arrange
    const { id, run, exists, notices, events } = await setup()
    pass(31)

    // Act
    const previewed = await run(true)
    const warned = await run()
    const again = await run()
    pass(15)
    const due = await run(true)
    const stillThere = await exists()
    const removed = await run()

    // Assert
    expect(previewed).toMatchObject({ dryRun: true, expiredSessions: 1, noticedUsers: [id] })
    expect(warned).toMatchObject({ expiredSessions: 1, inactiveUsers: [], noticedUsers: [id] })
    expect(again.noticedUsers).toEqual([])
    expect(notices).toHaveLength(1)
    expect(notices[0]?.deleteAt).toEqual(new Date('2027-02-03T10:00:00Z'))
    expect(due.inactiveUsers).toEqual([id])
    expect(stillThere).toBe(true)
    expect(removed.inactiveUsers).toEqual([id])
    expect(await exists()).toBe(false)
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining(['user.inactivity-noticed', 'user.deleted', 'user.erased']),
    )
  })

  it('keeps a user who signs in after the notice', async () => {
    // Arrange
    const { run, exists, browser } = await setup()
    pass(31)
    await run()
    await browser.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } })
    pass(15)

    // Act
    const result = await run()

    // Assert
    expect(result).toMatchObject({ inactiveUsers: [], noticedUsers: [] })
    expect(await exists()).toBe(true)
  })

  it.each([
    ['the database', {}],
    ['secondary storage only', { secondaryStorage: memoryStorage() }],
  ])('keeps a user whose session is still in use, with sessions in %s', async (_, extra) => {
    // Arrange
    const { run, exists, browser } = await setup(
      {},
      { ...extra, session: { maxLifetime: 365 * 86_400 } },
    )
    for (let week = 0; week < 8; week++) {
      pass(6)
      await browser.call('/get-session')
    }

    // Act
    const live = await run()
    pass(20) // The session is over now, but was in use 20 days ago.
    const ended = await run()

    // Assert
    expect([live.noticedUsers, ended.noticedUsers]).toEqual([[], []])
    expect(await exists()).toBe(true)
  })

  it('counts using an API key as activity', async () => {
    // Arrange
    const { run, store, id } = await setup()
    pass(31)
    await store.create('apiKey', {
      userId: id,
      name: 'ci',
      keyHash: 'h',
      start: 's',
      enabled: true,
      lastUsedAt: new Date(),
    })

    // Act
    const result = await run()

    // Assert
    expect(result.noticedUsers).toEqual([])
  })

  it('does not start the clock when the notice could not be sent', async () => {
    // Arrange
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('mail is down'))
      .mockResolvedValue(undefined)
    const { run, id } = await setup({ sendInactiveNotice: send })
    pass(31)

    // Act
    const first = await run()
    const second = await run()

    // Assert
    expect(first.noticedUsers).toEqual([])
    expect(second.noticedUsers).toEqual([id])
  })

  it('leaves an account it may not delete, says so, and never touches an anonymized one', async () => {
    // Arrange
    const refusing = await setup(
      {},
      {
        user: {
          deleteUser: { enabled: true, beforeDelete: () => Promise.reject(new Error('no')) },
        },
      },
    )
    const anonymized = await setup()
    await anonymized.auth.api.eraseUser({ body: { userId: anonymized.id, mode: 'anonymize' } })
    pass(31)
    for (const app of [refusing, anonymized]) await app.run()
    pass(31)

    // Act
    const results = [await refusing.run(), await anonymized.run()]

    // Assert
    expect(results[0]).toMatchObject({ failedUsers: [refusing.id], inactiveUsers: [] })
    expect(results[1]).toMatchObject({ failedUsers: [], inactiveUsers: [], noticedUsers: [] })
    expect([await refusing.exists(), await anonymized.exists()]).toEqual([true, true])
  })

  it('carries out a scheduled deletion that is due instead of forgetting it', async () => {
    // Arrange
    const { run, exists, browser, auth } = await setup(
      {},
      {
        user: { deleteUser: { enabled: true, gracePeriod: 7 * 86_400 } },
      },
    )
    await browser.call('/delete-user', { body: { password: PASSWORD } })
    pass(3)
    const early = await run()
    const keptWaiting = await exists()
    pass(5)

    // Act
    const preview = await run(true)
    const result = await run()
    const purge = await auth.api.purgeExpired()

    // Assert
    expect(early.scheduledDeletions).toBe(0)
    expect(keptWaiting).toBe(true)
    expect(preview.scheduledDeletions).toBe(1)
    expect(result.scheduledDeletions).toBe(1)
    expect(purge.deletedUsers).toBe(0)
    expect(await exists()).toBe(false)
  })
})
