import { createScryptHasher } from '@authward/core'
import { describe, expect, it, vi } from 'vitest'
import {
  fromAuth0,
  importUsers,
  isBcrypt,
  legacyPasswords,
  verifyBcrypt,
  verifyFirebase,
} from '../src'
import { bcryptCost } from '../src/hashes/bcrypt'
import { migrateAuth } from './fixture'

const BCRYPT_4 = '$2b$04$9ZzO6/pew4UbzoQS3rvyS.A8gZyeqrVKjsgZ2penFuasL.ajrASgu'
const BCRYPT_3 = BCRYPT_4.replace('$04$', '$03$')
const BCRYPT_0 = BCRYPT_4.replace('$04$', '$00$')
const BCRYPT_32 = BCRYPT_4.replace('$04$', '$32$')

const FIREBASE = {
  signerKey:
    'jxspr8Ki0RYycVU8zykbdLGjFQ3McFUH0uiiTvC8pVMXAn210wjLNmdZJzxUECKbm0QsEmYUSDzZvpjeJ9WmXA==',
  saltSeparator: 'Bw==',
  rounds: 8,
  memCost: 14,
}

describe('Firebase hash validation and bypass prevention', () => {
  it('refuses empty signerKey, empty hash/salt, length mismatch and non-integer bounds', async () => {
    // Act
    const results = await Promise.all([
      verifyFirebase({ ...FIREBASE, signerKey: '' }, '42xEC+ixf3L2lw==', '', 'anything'),
      verifyFirebase(FIREBASE, '', '', 'anything'),
      verifyFirebase(FIREBASE, '42xEC+ixf3L2lw==', 'Bw==', 'user1password'),
      verifyFirebase({ ...FIREBASE, memCost: 14.5 }, '42xEC+ixf3L2lw==', FIREBASE.signerKey, 'x'),
      verifyFirebase(
        { ...FIREBASE, rounds: Number.NaN },
        '42xEC+ixf3L2lw==',
        FIREBASE.signerKey,
        'x',
      ),
    ])

    // Assert
    expect(results).toEqual([false, false, false, false, false])
  })

  it.each([
    ['empty signerKey', { ...FIREBASE, signerKey: '' }],
    ['invalid base64 signerKey', { ...FIREBASE, signerKey: 'not!base64!' }],
    ['invalid base64 saltSeparator', { ...FIREBASE, saltSeparator: 'bad!sep' }],
    ['non-integer memCost', { ...FIREBASE, memCost: 14.5 }],
    ['memCost out of range', { ...FIREBASE, memCost: 17 }],
    ['rounds out of range', { ...FIREBASE, rounds: 0 }],
    ['NaN rounds', { ...FIREBASE, rounds: Number.NaN }],
  ])('eagerly rejects invalid firebase config (%s) in legacyPasswords', (_, firebase) => {
    // Act and assert
    expect(() => legacyPasswords({ firebase })).toThrow(/firebase/i)
  })

  it('rejects malformed $firebase-scrypt$ hashes in legacyPasswords.verify', async () => {
    // Arrange
    const hasher = legacyPasswords({ firebase: FIREBASE })

    // Act
    const results = await Promise.all([
      hasher.verify({ hash: '$firebase-scrypt$', password: 'x' }),
      hasher.verify({ hash: '$firebase-scrypt$42xEC+ixf3L2lw==$', password: 'x' }),
      hasher.verify({ hash: '$firebase-scrypt$$Bw==', password: 'x' }),
      hasher.verify({ hash: '$firebase-scrypt$Bw==$Bw==$extra', password: 'x' }),
    ])

    // Assert
    expect(results).toEqual([false, false, false, false])
  })

  it('accepts valid $scrypt$ hashes and drops malformed scrypt/firebase hashes', async () => {
    // Arrange
    const auth = migrateAuth(FIREBASE)
    const validScrypt = await createScryptHasher({ logN: 10 }).hash('secret-pass')
    const user = (id: string, passwordHash: string) => ({
      id,
      email: `${id}@example.com`,
      name: id,
      emailVerified: true,
      passwordHash,
    })

    // Act
    const result = await importUsers(auth, [
      user('u0', validScrypt),
      user('u1', '$scrypt$broken'),
      user('u2', '$ba-scrypt$nothex'),
      user('u3', '$firebase-scrypt$onlyone'),
      user('u4', '$firebase-scrypt$Bw==$'),
      user('u5', '$firebase-scrypt$Bw==$Bw==$extra'),
    ])

    // Assert
    expect(result.created).toBe(6)
    expect(result.withoutPassword).toBe(5)
    expect(result.droppedCounts).toEqual({ password: 5 })
  })
})

describe('fromAuth0 cross-account hash attachment protection', () => {
  it('matches by user_id/Id first and never attaches hashes to social or SAML-only rows', () => {
    // Act
    const users = fromAuth0({
      users: [
        {
          user_id: 'auth0|1',
          email: 'a@example.com',
          email_verified: false,
          identities: [{ provider: 'auth0', user_id: '1' }],
        },
        {
          user_id: 'google-oauth2|2',
          email: 'social@example.com',
          email_verified: true,
          identities: [{ provider: 'google-oauth2', user_id: '2' }],
        },
        {
          user_id: 'samlp|corp|3',
          email: 'saml@example.com',
          email_verified: true,
          identities: [{ provider: 'samlp', user_id: '3' }],
        },
      ],
      passwordHashes: [
        { Id: 'auth0|1', email: 'different@example.com', passwordHash: BCRYPT_4 },
        { email: 'social@example.com', email_verified: true, passwordHash: BCRYPT_4 },
        {
          user_id: 'samlp|corp|3',
          email: 'saml@example.com',
          email_verified: true,
          passwordHash: BCRYPT_4,
        },
      ],
    })

    // Assert
    expect(users[0]?.passwordHash).toBe(BCRYPT_4)
    expect(users[1]?.passwordHash).toBeNull()
    expect(users[2]?.passwordHash).toBeNull()
  })

  it('requires unique email, DB identity and email_verified on both records for email fallback', () => {
    // Act
    const users = fromAuth0({
      users: [
        {
          user_id: 'auth0|ok',
          email: 'ok@example.com',
          email_verified: true,
          identities: [{ provider: 'auth0', user_id: 'ok' }],
        },
        {
          user_id: 'auth0|unverified-user',
          email: 'uv1@example.com',
          email_verified: false,
          identities: [{ provider: 'auth0', user_id: 'uv1' }],
        },
        {
          user_id: 'auth0|unverified-hash',
          email: 'uv2@example.com',
          email_verified: true,
          identities: [{ provider: 'auth0', user_id: 'uv2' }],
        },
        {
          user_id: 'auth0|dup',
          email: 'dup@example.com',
          email_verified: true,
          identities: [{ provider: 'auth0', user_id: 'dup' }],
        },
      ],
      passwordHashes: [
        { email: 'ok@example.com', email_verified: true, passwordHash: BCRYPT_4 },
        { email: 'uv1@example.com', email_verified: true, passwordHash: BCRYPT_4 },
        { email: 'uv2@example.com', email_verified: false, passwordHash: BCRYPT_4 },
        { email: 'dup@example.com', email_verified: true, passwordHash: BCRYPT_4 },
        { email: 'dup@example.com', email_verified: true, passwordHash: BCRYPT_4 },
      ],
    })

    // Assert
    expect(users[0]?.passwordHash).toBe(BCRYPT_4)
    expect(users[1]?.passwordHash).toBeNull()
    expect(users[2]?.passwordHash).toBeNull()
    expect(users[3]?.passwordHash).toBeNull()
  })
})

describe('bcrypt cost bounds', () => {
  it('enforces cost >= 4 consistently across isBcrypt, bcryptCost, custom bcrypt and import', async () => {
    // Arrange
    const customSpy = vi.fn(() => true)
    const hasher = legacyPasswords({ bcrypt: customSpy, maxBcryptCost: 14 })
    const auth = migrateAuth()

    // Act
    const verified = await Promise.all([
      hasher.verify({ hash: BCRYPT_3, password: 'x' }),
      hasher.verify({ hash: BCRYPT_0, password: 'x' }),
      verifyBcrypt(BCRYPT_3, 'x'),
    ])
    const imported = await importUsers(auth, [
      {
        id: 'low',
        email: 'low@example.com',
        name: 'Low',
        emailVerified: true,
        passwordHash: BCRYPT_3,
      },
    ])

    // Assert
    expect(isBcrypt(BCRYPT_3)).toBe(false)
    expect(isBcrypt(BCRYPT_0)).toBe(false)
    expect(isBcrypt(BCRYPT_32)).toBe(false)
    expect(bcryptCost(BCRYPT_3)).toBe(0)
    expect(verified).toEqual([false, false, false])
    expect(customSpy).not.toHaveBeenCalled()
    expect(imported.withoutPassword).toBe(1)
    expect(imported.droppedCounts).toEqual({ password: 1 })
  })
})
