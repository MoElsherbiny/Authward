import { describe, expect, it } from 'vitest'
import { createScryptHasher } from './hasher'

const hasher = createScryptHasher({ logN: 10 })
const PASSWORD = 'correct horse battery'

describe('createScryptHasher', () => {
  it('hashes to a PHC string with a fresh salt each time', async () => {
    // Act
    const first = await hasher.hash(PASSWORD)
    const second = await hasher.hash(PASSWORD)
    // Assert
    expect(first).toMatch(/^\$scrypt\$ln=10,r=8,p=5\$[\w-]{22}\$[\w-]{43}$/)
    expect(first).not.toBe(second)
  })

  it('verifies the right password and refuses a wrong one', async () => {
    // Arrange
    const hash = await hasher.hash(PASSWORD)
    // Act and assert
    expect(await hasher.verify({ hash, password: PASSWORD })).toBe(true)
    expect(await hasher.verify({ hash, password: 'correct horse batterY' })).toBe(false)
  })

  it('treats Unicode forms of the same password as equal', async () => {
    // Arrange
    const hash = await hasher.hash('caf\u00e9-password')
    // Act and assert
    expect(await hasher.verify({ hash, password: 'cafe\u0301-password' })).toBe(true)
  })

  it('refuses malformed or oversized hashes without throwing', async () => {
    // Arrange
    const tooCostly = ['', 'scrypt', 'ln=30,r=8,p=1', 'AAAA', 'AAAAAAAAAAAAAAAAAAAAAA'].join('$')
    const shortKey = ['', 'scrypt', 'ln=10,r=8,p=1', 'AAAA', 'AAAA'].join('$')
    // Act and assert
    expect(await hasher.verify({ hash: 'plain', password: 'x' })).toBe(false)
    expect(await hasher.verify({ hash: tooCostly, password: 'x' })).toBe(false)
    expect(await hasher.verify({ hash: shortKey, password: 'x' })).toBe(false)
  })

  it('asks for a rehash when the stored cost is lower than today', async () => {
    // Arrange
    const old = await hasher.hash(PASSWORD)
    const stronger = createScryptHasher({ logN: 11 })
    // Act and assert
    expect(stronger.needsRehash?.(old)).toBe(true)
    expect(stronger.needsRehash?.('plain')).toBe(true)
    expect(hasher.needsRehash?.(old)).toBe(false)
    expect(await stronger.verify({ hash: old, password: PASSWORD })).toBe(true)
  })

  it('defaults to the OWASP minimum and upgrades hashes from the old p=1 default', () => {
    // Arrange
    const hasher = createScryptHasher()
    const oldDefault =
      '$scrypt$ln=14,r=8,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
    const today = oldDefault.replace('p=1', 'p=5')
    // Act and assert
    expect(hasher.needsRehash?.(oldDefault)).toBe(true)
    expect(hasher.needsRehash?.(today)).toBe(false)
  })

  it('refuses unsafe settings at start-up', () => {
    // Act and assert
    expect(() => createScryptHasher({ logN: 8 })).toThrow('logN')
    expect(() => createScryptHasher({ r: 0 })).toThrow('r must be')
  })
})
