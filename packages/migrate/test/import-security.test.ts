import { importTwoFactor } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { fromAuth0, fromFirebase, fromSupabase, importUsers } from '../src'
import { betterAuthHash, migrateAuth, signIn, storedHash } from './fixture'
import { app, everything, TOTP } from './full-app'

describe('guarded columns, username NFKC and strict boolean parsing', () => {
  it('blocks guarded plugin/system fields from user.fields and NFKC-normalizes username', async () => {
    // Arrange
    const auth = everything()
    const { store } = await auth.$context

    // Act
    const result = await importUsers(auth, [
      {
        id: 'u_norm',
        email: 'norm@example.com',
        name: 'Norm',
        emailVerified: true,
        username: '  \uFF21da_L  ',
        fields: {
          phoneNumber: '+15551112222',
          phoneNumberVerified: true,
          username: 'hijacked',
          displayUsername: 'Hijacked',
          isAnonymous: true,
          updatedAt: new Date(0),
          plan: 'starter',
        },
      },
    ])
    const saved = await store.findOne<Record<string, unknown>>('user', [
      { field: 'id', value: 'u_norm' },
    ])

    // Assert
    expect(result.droppedCounts).toEqual({ field: 6 })
    expect(saved).toMatchObject({
      username: 'ada_l',
      displayUsername: '\uFF21da_L',
      plan: 'starter',
    })
    expect(saved?.phoneNumber ?? null).toBeNull()
  })

  it('uses isTrue for blocked, disabled and is_anonymous flags', () => {
    // Act
    const auth0 = fromAuth0({
      users: [
        { user_id: 'auth0|a', email: 'a@example.com', blocked: 'true' },
        { user_id: 'auth0|b', email: 'b@example.com', blocked: 1 },
      ],
    })
    const firebase = fromFirebase({
      users: [
        { localId: 'f1', email: 'f1@example.com', disabled: 'true' },
        { localId: 'f2', email: 'f2@example.com', disabled: 1 },
      ],
    })
    const supabase = fromSupabase({
      users: [
        { id: 's1', email: 's1@example.com', is_anonymous: 'true' },
        { id: 's2', email: 's2@example.com', is_anonymous: 1 },
        { id: 's3', email: 's3@example.com', is_anonymous: 't' },
        { id: 's4', email: 's4@example.com', is_anonymous: 'false' },
      ],
    })

    // Assert
    expect(auth0.every((u) => u.ban !== undefined)).toBe(true)
    expect(firebase.every((u) => u.ban !== undefined)).toBe(true)
    expect(supabase.map((u) => u.id)).toEqual(['s4'])
  })
})

describe('MFA downgrade protection', () => {
  it('drops passwordHash when MFA cannot be imported unless allowTwoFactorDowngrade is true', async () => {
    // Arrange
    const passwordHash = `$ba-scrypt$${betterAuthHash('secret-pass')}`
    const noSecretUser = {
      id: 'mfa_nosecret',
      email: 'nosecret@example.com',
      name: 'No Secret',
      emailVerified: true,
      passwordHash,
      twoFactor: {},
    }
    const badSecretUser = {
      id: 'mfa_badsecret',
      email: 'badsecret@example.com',
      name: 'Bad Secret',
      emailVerified: true,
      passwordHash,
      twoFactor: { totpSecret: 'SHORT' },
    }
    const authProtected = everything()
    const authDowngraded = everything()

    // Act
    const protectedRes = await importUsers(authProtected, [noSecretUser, badSecretUser], {
      importTwoFactor,
    })
    const downgradedRes = await importUsers(authDowngraded, [noSecretUser, badSecretUser], {
      importTwoFactor,
      allowTwoFactorDowngrade: true,
    })

    // Assert
    expect(protectedRes.withoutPassword).toBe(2)
    expect(protectedRes.droppedCounts).toEqual({ 'two-factor': 2, password: 2 })
    expect(await storedHash(authProtected, 'mfa_nosecret')).toBe('')
    expect(await storedHash(authProtected, 'mfa_badsecret')).toBe('')
    expect(await signIn(authProtected, 'nosecret@example.com', 'secret-pass')).toBe(401)
    expect(await signIn(authProtected, 'badsecret@example.com', 'secret-pass')).toBe(401)

    expect(downgradedRes.withoutPassword).toBe(0)
    expect(downgradedRes.droppedCounts).toEqual({ 'two-factor': 2 })
    expect(await signIn(authDowngraded, 'nosecret@example.com', 'secret-pass')).toBe(200)
    expect(await signIn(authDowngraded, 'badsecret@example.com', 'secret-pass')).toBe(200)
  })

  it('drops passwordHash when importTwoFactor is omitted unless allowTwoFactorDowngrade is true', async () => {
    // Arrange
    const auth = app()
    const user = {
      id: 'mfa_no_fn',
      email: 'nofn@example.com',
      name: 'No Fn',
      emailVerified: true,
      passwordHash: `$ba-scrypt$${betterAuthHash('secret-pass')}`,
      twoFactor: { totpSecret: TOTP },
    }

    // Act
    const result = await importUsers(auth, [user])

    // Assert
    expect(result.withoutPassword).toBe(1)
    expect(result.droppedCounts).toEqual({ 'two-factor': 1, password: 1 })
    expect(await storedHash(auth, 'mfa_no_fn')).toBe('')
  })
})

describe('importUsers edge cases', () => {
  it('handles NaN and non-finite concurrency safely', async () => {
    // Arrange
    const auth = migrateAuth()
    const u1 = { id: 'c1', email: 'c1@example.com', name: 'C1', emailVerified: true }
    const u2 = { id: 'c2', email: 'c2@example.com', name: 'C2', emailVerified: true }

    // Act
    const r1 = await importUsers(auth, [u1], { concurrency: Number.NaN })
    const r2 = await importUsers(auth, [u2], { concurrency: Number.POSITIVE_INFINITY })

    // Assert
    expect(r1.created).toBe(1)
    expect(r2.created).toBe(1)
  })

  it('emits final onProgress when all users are skipped', async () => {
    // Arrange
    const auth = migrateAuth()
    const progress: { done: number; total: number }[] = []

    // Act
    const result = await importUsers(
      auth,
      [
        { email: 'bad email', name: 'Bad1', emailVerified: false },
        { email: 'also bad', name: 'Bad2', emailVerified: false },
      ],
      { onProgress: (p) => void progress.push(p) },
    )

    // Assert
    expect(result.created).toBe(0)
    expect(result.skipped).toHaveLength(2)
    expect(progress).toEqual([{ done: 2, total: 2 }])
  })

  it('validates custom placeholderEmail output against EMAIL', async () => {
    // Arrange
    const auth = everything()

    // Act
    const result = await importUsers(
      auth,
      [{ id: 'p1', phoneNumber: '+15551234567', name: 'Phone Only', emailVerified: false }],
      { placeholderEmail: () => 'not-a-valid-email' },
    )

    // Assert
    expect(result.created).toBe(0)
    expect(result.skipped).toEqual([
      { id: 'p1', phoneNumber: '+15551234567', reason: 'invalid-email' },
    ])
  })
})
