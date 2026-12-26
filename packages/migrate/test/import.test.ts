import { describe, expect, it } from 'vitest'
import { fromBetterAuth, fromFirebase, fromSupabase, importUsers } from '../src'
import { betterAuthHash, migrateAuth, signIn, storedHash } from './fixture'

// A Better Auth database as its tables look after a few sign-ups.
function betterAuthSample() {
  return {
    users: [
      {
        id: 'u_ada',
        name: 'Ada Lovelace',
        email: 'Ada@Example.com',
        emailVerified: true,
        image: null,
        createdAt: '2025-03-01T10:00:00.000Z',
      },
      { id: 'u_alan', name: 'Alan', email: 'alan@example.com', emailVerified: false },
    ],
    accounts: [
      {
        userId: 'u_ada',
        providerId: 'credential',
        accountId: 'u_ada',
        password: betterAuthHash('analytical engine'),
      },
      { userId: 'u_ada', providerId: 'github', accountId: '1815', accessToken: 'gho_secret' },
      { userId: 'u_alan', providerId: 'google', accountId: 'g-1912' },
    ],
  }
}

describe('importUsers', () => {
  it('lets a Better Auth user sign in with the same password, then upgrades the hash', async () => {
    // Arrange
    const auth = migrateAuth()
    const result = await importUsers(auth, fromBetterAuth(betterAuthSample()))

    // Act
    const wrong = await signIn(auth, 'ada@example.com', 'difference engine')
    const right = await signIn(auth, 'ada@example.com', 'analytical engine')
    const again = await signIn(auth, 'ada@example.com', 'analytical engine')

    // Assert
    expect(result).toEqual({
      created: 2,
      skipped: [],
      failed: [],
      dropped: [],
      droppedCounts: {},
      withoutPassword: 1,
      withoutSignInMethod: [{ id: 'u_alan', email: 'alan@example.com' }],
      missingProviders: ['github', 'google'],
    })
    expect(wrong).toBe(401)
    expect(right).toBe(200)
    expect(again).toBe(200)
    expect(await storedHash(auth, 'u_ada')).toMatch(/^\$scrypt\$/)
  })

  it('keeps ids and linked accounts but never imports OAuth tokens', async () => {
    // Arrange
    const auth = migrateAuth()
    await importUsers(auth, fromBetterAuth(betterAuthSample()))
    const context = await auth.$context

    // Act
    const accounts = await context.store.findMany<Record<string, unknown>>('account', {
      where: [{ field: 'userId', value: 'u_ada' }],
    })
    const github = accounts.find((row) => row.providerId === 'github')

    // Assert
    expect(accounts).toHaveLength(2)
    expect(github?.accountId).toBe('1815')
    expect(github?.accessToken ?? null).toBeNull()
  })

  it('skips users that exist, repeat or have no valid email, and writes nothing on a dry run', async () => {
    // Arrange
    const auth = migrateAuth()
    await importUsers(auth, fromBetterAuth(betterAuthSample()))
    const users = [
      { email: 'ADA@example.com', name: 'Again', emailVerified: true },
      { email: 'new@example.com', name: 'New', emailVerified: true },
      { email: 'new@example.com', name: 'Twice', emailVerified: true },
      { email: 'not an email', name: 'Bad', emailVerified: false },
      { id: 'u_alan', email: 'other@example.com', name: 'Same id', emailVerified: false },
    ]

    // Act
    const result = await importUsers(auth, users, { dryRun: true })
    const context = await auth.$context

    // Assert
    expect(result.created).toBe(1)
    expect(result.skipped).toEqual([
      { email: 'not an email', reason: 'invalid-email' },
      { email: 'new@example.com', reason: 'duplicate-email' },
      { email: 'ada@example.com', reason: 'exists' },
      { id: 'u_alan', email: 'other@example.com', reason: 'exists' },
    ])
    expect(await context.store.count('user')).toBe(2)
  })

  it('drops a password column it cannot check instead of storing it as a hash', async () => {
    // Arrange
    const auth = migrateAuth()

    // Act
    const result = await importUsers(auth, [
      {
        id: 'u_plain',
        email: 'plain@example.com',
        name: 'Plain',
        emailVerified: true,
        passwordHash: 'hunter2',
      },
    ])
    const status = await signIn(auth, 'plain@example.com', 'hunter2')

    // Assert
    expect(result.withoutPassword).toBe(1)
    expect(result.droppedCounts).toEqual({ password: 1 })
    expect(JSON.stringify(result)).not.toContain('hunter2')
    expect(await storedHash(auth, 'u_plain')).toBe('')
    expect(status).toBe(401)
  })

  it('lets Supabase and Firebase users sign in with their old passwords', async () => {
    // Arrange
    const firebase = {
      signerKey:
        'jxspr8Ki0RYycVU8zykbdLGjFQ3McFUH0uiiTvC8pVMXAn210wjLNmdZJzxUECKbm0QsEmYUSDzZvpjeJ9WmXA==',
      saltSeparator: 'Bw==',
      rounds: 8,
      memCost: 14,
    }
    const auth = migrateAuth(firebase)
    const supabase = fromSupabase({
      users: [
        {
          id: '9b1f',
          email: 'sb@example.com',
          encrypted_password: '$2b$04$9ZzO6/pew4UbzoQS3rvyS.A8gZyeqrVKjsgZ2penFuasL.ajrASgu',
          email_confirmed_at: '2025-01-01T00:00:00Z',
          raw_user_meta_data: { full_name: 'Sam Base' },
        },
      ],
    })
    const fire = fromFirebase({
      users: [
        {
          localId: 'fb1',
          email: 'fb@example.com',
          emailVerified: true,
          passwordHash:
            'lSrfV15cpx95/sZS2W9c9Kp6i/LVgQNDNC/qzrCnh1SAyZvqmZqAjTdn3aoItz+VHjoZilo78198JAdRuid5lQ==',
          salt: '42xEC+ixf3L2lw==',
          createdAt: '1700000000000',
          providerUserInfo: [{ providerId: 'password', rawId: 'fb@example.com' }],
        },
      ],
    })
    await importUsers(auth, [...supabase, ...fire])

    // Act
    const sb = await signIn(auth, 'sb@example.com', 'correct horse battery staple')
    const fb = await signIn(auth, 'fb@example.com', 'user1password')

    // Assert
    expect(supabase[0]?.name).toBe('Sam Base')
    expect(fire[0]?.accounts).toEqual([])
    expect(sb).toBe(200)
    expect(fb).toBe(200)
  })
})
