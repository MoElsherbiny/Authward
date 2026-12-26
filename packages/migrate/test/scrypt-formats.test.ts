import { createCipheriv, randomBytes, scryptSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { isBetterAuthHash, verifyBetterAuth, verifyFirebase } from '../src/hashes/scrypt-formats'

/** Builds a hash the way @better-auth/utils does, with Node's own scrypt. */
function betterAuthHash(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const key = scryptSync(password.normalize('NFKC'), salt, 64, {
    N: 16_384,
    r: 16,
    p: 1,
    maxmem: 128 * 16_384 * 16 * 2,
  })
  return `${salt}:${key.toString('hex')}`
}

const FIREBASE = {
  signerKey:
    'jxspr8Ki0RYycVU8zykbdLGjFQ3McFUH0uiiTvC8pVMXAn210wjLNmdZJzxUECKbm0QsEmYUSDzZvpjeJ9WmXA==',
  saltSeparator: 'Bw==',
  rounds: 8,
  memCost: 14,
}

/** Builds a Firebase hash with Node's scrypt and AES, independent of the code under test. */
function firebaseHash(password: string, saltB64: string): string {
  const salt = Buffer.concat([
    Buffer.from(saltB64, 'base64'),
    Buffer.from(FIREBASE.saltSeparator, 'base64'),
  ])
  const derived = scryptSync(password, salt, 64, {
    N: 2 ** FIREBASE.memCost,
    r: FIREBASE.rounds,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
  const cipher = createCipheriv('aes-256-ctr', derived.subarray(0, 32), Buffer.alloc(16))
  const signer = Buffer.from(FIREBASE.signerKey, 'base64')
  return Buffer.concat([cipher.update(signer), cipher.final()]).toString('base64')
}

describe('Better Auth hashes', () => {
  it('accepts the right password and refuses a wrong one', async () => {
    // Arrange
    const hash = betterAuthHash('Sup3r secret!')

    // Act
    const right = await verifyBetterAuth(hash, 'Sup3r secret!')
    const wrong = await verifyBetterAuth(hash, 'Sup3r secret?')

    // Assert
    expect(isBetterAuthHash(hash)).toBe(true)
    expect(right).toBe(true)
    expect(wrong).toBe(false)
  })

  it('normalises the password the way Better Auth does', async () => {
    // Arrange: "é" typed as one code point, checked as "e" plus an accent.
    const hash = betterAuthHash('caf\u00e9')

    // Act
    const result = await verifyBetterAuth(hash, 'cafe\u0301')

    // Assert
    expect(result).toBe(true)
  })
})

describe('Firebase hashes', () => {
  it('matches the published Firebase sample', async () => {
    // Arrange
    const expected =
      'lSrfV15cpx95/sZS2W9c9Kp6i/LVgQNDNC/qzrCnh1SAyZvqmZqAjTdn3aoItz+VHjoZilo78198JAdRuid5lQ=='

    // Act
    const nodeHash = firebaseHash('user1password', '42xEC+ixf3L2lw==')
    const result = await verifyFirebase(FIREBASE, '42xEC+ixf3L2lw==', expected, 'user1password')

    // Assert
    expect(nodeHash).toBe(expected)
    expect(result).toBe(true)
  })

  it('refuses a wrong password and settings out of range', async () => {
    // Arrange
    const salt = randomBytes(12).toString('base64')
    const hash = firebaseHash('hunter2hunter2', salt)

    // Act
    const wrong = await verifyFirebase(FIREBASE, salt, hash, 'hunter2hunter3')
    const huge = await verifyFirebase({ ...FIREBASE, memCost: 30 }, salt, hash, 'hunter2hunter2')

    // Assert
    expect(wrong).toBe(false)
    expect(huge).toBe(false)
  })
})
