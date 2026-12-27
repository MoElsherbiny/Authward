import { describe, expect, it } from 'vitest'
import { importUsers, legacyPasswords, verifyBcrypt } from '../src'
import { toDate } from '../src/sources/shared'
import { migrateAuth } from './fixture'

const COST_4 = '$2b$04$9ZzO6/pew4UbzoQS3rvyS.A8gZyeqrVKjsgZ2penFuasL.ajrASgu'
const costly = (cost: number) => COST_4.replace('$04$', `$${cost}$`)

describe('old password checks', () => {
  it('lets other work run while a costly bcrypt check is going on', async () => {
    // Arrange
    let longest = 0
    let last = performance.now()
    let running = true
    const tick = () => {
      const now = performance.now()
      longest = Math.max(longest, now - last)
      last = now
      if (running) setTimeout(tick, 0)
    }
    tick()
    const started = performance.now()

    // Act
    await verifyBcrypt(costly(12), 'x')
    running = false
    const whole = performance.now() - started

    // Assert
    expect(whole).toBeGreaterThan(50)
    expect(longest).toBeLessThan(whole / 2)
  })

  it('refuses a cost above the limit, which you can change', async () => {
    // Arrange
    const strict = legacyPasswords({ maxBcryptCost: 4 })
    const hash = costly(5)

    // Act. CPU time, as a busy machine also makes the test wait for its turn.
    const started = process.cpuUsage()
    const results = [
      await strict.verify({ hash, password: 'x' }),
      await verifyBcrypt(costly(15), 'x'),
    ]

    // Assert
    expect(results).toEqual([false, false])
    expect(process.cpuUsage(started).user / 1000).toBeLessThan(1000)
    expect(() => legacyPasswords({ maxBcryptCost: 31 })).toThrow(/maxBcryptCost/)
  })

  it('uses a faster bcrypt and your own checks when you give them', async () => {
    // Arrange
    const hasher = legacyPasswords({
      bcrypt: (password, hash) => password === 'native' && hash === COST_4,
      verifiers: [
        {
          matches: (hash) => hash.startsWith('$argon2id$'),
          verify: async ({ password }) => password === 'argon',
        },
      ],
    })

    // Act
    const results = await Promise.all([
      hasher.verify({ hash: COST_4, password: 'native' }),
      hasher.verify({ hash: '$argon2id$v=19$x', password: 'argon' }),
      hasher.verify({ hash: '$argon2id$v=19$x', password: 'nope' }),
    ])

    // Assert
    expect(results).toEqual([true, true, false])
    expect(hasher.needsRehash?.('$argon2id$v=19$x')).toBe(true)
  })

  it('reports a bcrypt cost nobody could sign in with, and keeps formats you accept', async () => {
    // Arrange
    const user = { name: 'U', emailVerified: true }

    // Act
    const result = await importUsers(
      migrateAuth(),
      [
        { ...user, email: 'a@example.com', passwordHash: costly(15) },
        { ...user, email: 'b@example.com', passwordHash: '$argon2id$v=19$x' },
      ],
      { acceptHash: (hash) => hash.startsWith('$argon2id$') },
    )

    // Assert
    expect(result).toMatchObject({ created: 2, withoutPassword: 1 })
    expect(result.dropped).toEqual([
      { email: 'a@example.com', what: 'password', why: 'bcrypt cost 15 is above the limit' },
    ])
  })
})

describe('dates', () => {
  it.each([
    [1_766_397_600, '2025-12-22T10:00:00.000Z'],
    ['1766397600', '2025-12-22T10:00:00.000Z'],
    [1_766_397_600_000, '2025-12-22T10:00:00.000Z'],
    ['1766397600000000', '2025-12-22T10:00:00.000Z'],
    [951_782_400, '2000-02-29T00:00:00.000Z'],
    ['2025-12-22T10:00:00Z', '2025-12-22T10:00:00.000Z'],
  ])('reads %s', (value, expected) => {
    // Act and assert
    expect(toDate(value)?.toISOString()).toBe(expected)
  })
})
