import { describe, expect, it } from 'vitest'
import { isBcrypt, verifyBcrypt } from '../src/hashes/bcrypt'
import { piWords } from '../src/hashes/blowfish-pi'

// Hashes made by bcryptjs 3.0.3, plus vectors from Openwall's crypt_blowfish suite.
const VECTORS: [string, string][] = [
  ['correct horse battery staple', '$2b$04$9ZzO6/pew4UbzoQS3rvyS.A8gZyeqrVKjsgZ2penFuasL.ajrASgu'],
  ['pässwörd ✓', '$2b$05$H2U9nNe5asNalcoTuOF.feGKlp1hnu4TsopVF1CJdAcAGlivViA6q'],
  ['', '$2b$04$ejhH/whzVioAAZt8rXusY.oVd7cn4OyMUzB9QAteZOc5GaB6Cvfmu'],
  ['a'.repeat(80), '$2b$04$jU.F04qo6MCm6wV9AsgyCO43sN7egXrPHZb7XSSvfbJuEmho.DJgm'],
  ['U*U', '$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW'],
  ['U*U*', '$2a$05$CCCCCCCCCCCCCCCCCCCCC.VGOzA784oUp/Z0DY336zx7pLYAy0lwK'],
  ['U*U*U', '$2a$05$XXXXXXXXXXXXXXXXXXXXXOAcXxm9kjPGEMsLznoKqmqw7tc8WCx4a'],
]

describe('bcrypt', () => {
  it('starts from the right digits of pi', async () => {
    // Arrange
    const words = piWords()

    // Act
    const checks = [words[0], words[1], words[18], words[1041]]

    // Assert
    expect(words.length).toBe(1042)
    expect(checks).toEqual([0x243f6a88, 0x85a308d3, 0xd1310ba6, 0x3ac372e6])
  })

  it.each(VECTORS)('accepts the right password for %j', async (password, hash) => {
    // Arrange
    const wrong = `${password}x`

    // Act
    const right = await verifyBcrypt(hash, password)
    const rejected = await verifyBcrypt(hash, wrong)

    // Assert
    expect(right).toBe(true)
    expect(rejected).toBe(password.length >= 72)
  })

  it('accepts the $2y$ prefix PHP writes', async () => {
    // Arrange
    const hash = VECTORS[0]?.[1].replace('$2b$', '$2y$') ?? ''

    // Act
    const result = await verifyBcrypt(hash, 'correct horse battery staple')

    // Assert
    expect(result).toBe(true)
  })

  it('refuses malformed hashes, $2x$ and costs that would stall the server', async () => {
    // Arrange
    const base = VECTORS[0]?.[1] ?? ''
    const hashes = [
      base.replace('$2b$', '$2x$'),
      base.replace('$04$', '$03$'),
      base.replace('$04$', '$15$'),
      base.slice(0, -1),
      'plain text',
    ]

    // Act
    const results = await Promise.all(
      hashes.map((hash) => verifyBcrypt(hash, 'correct horse battery staple')),
    )

    // Assert
    expect(results).toEqual([false, false, false, false, false])
    expect(isBcrypt(base)).toBe(true)
    expect(isBcrypt(hashes[0] ?? '')).toBe(false)
  })
})
