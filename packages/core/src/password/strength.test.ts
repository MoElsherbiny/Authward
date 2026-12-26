import { describe, expect, it } from 'vitest'
import { scorePassword } from './strength'

describe('scorePassword', () => {
  it.each([
    ['password', 0],
    ['12345678', 0],
    ['correct horse battery staple', 4],
    ['Tr0ub4dor&3x', 3],
  ])('scores %s as %i', (password, expected) => {
    // Act
    const score = scorePassword(password)

    // Assert
    expect(score).toBe(expected)
  })

  it('scores a password built on a hint lower', async () => {
    // Arrange
    const password = 'adalovelace2026'

    // Act
    const plain = scorePassword(password)
    const hinted = scorePassword(password, ['adalovelace'])

    // Assert
    expect(hinted).toBeLessThan(plain)
  })

  it('takes points off runs such as aaaa and 1234', () => {
    // Act
    const runs = scorePassword('aaaa1234bcdeXYZ!')
    const mixed = scorePassword('qx7#mL2pW9vz!Kd4')

    // Assert
    expect(runs).toBeLessThan(mixed)
  })
})
