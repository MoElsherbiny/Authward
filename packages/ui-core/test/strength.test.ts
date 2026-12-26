import { describe, expect, it } from 'vitest'
import { passwordStrength } from '../src'

describe('passwordStrength parity with core scorePassword', () => {
  it.each([
    ['', [], 0, 'strength.veryWeak'],
    ['short1', [], 0, 'strength.veryWeak'],
    ['aaaaaaaaaaaa', [], 0, 'strength.veryWeak'],
    ['abcabcabcabc', [], 0, 'strength.veryWeak'],
    ['password', [], 0, 'strength.veryWeak'],
    ['passw0rd', [], 0, 'strength.veryWeak'],
    ['password123', [], 0, 'strength.veryWeak'],
    ['sunshine', [], 0, 'strength.veryWeak'],
    ['princess', [], 0, 'strength.veryWeak'],
    ['football', [], 0, 'strength.veryWeak'],
    ['baseball', [], 0, 'strength.veryWeak'],
    ['master', [], 0, 'strength.veryWeak'],
    ['login', [], 0, 'strength.veryWeak'],
    ['abcdefgh', [], 0, 'strength.veryWeak'],
    ['abcdefgh1234', [], 0, 'strength.veryWeak'],
    ['tricky12', [], 1, 'strength.weak'],
    ['Tricky12', [], 2, 'strength.fair'],
    ['lowercaseonly', [], 2, 'strength.fair'],
    ['sixteencharwords', [], 3, 'strength.good'],
    ['twentycharwordshere!', [], 4, 'strength.strong'],
    ['twentycharwordshereq', [], 4, 'strength.strong'],
    ['Mixed-Case-Passphrase-99', [], 4, 'strength.strong'],
    // Pattern runs penalize 4+ repeated or sequential characters.
    ['Tricky1234!!', [], 2, 'strength.fair'],
    ['Tricky4321!!', [], 2, 'strength.fair'],
    ['Trickyzzzz!!', [], 2, 'strength.fair'],
    // Hints remove personal words (case-insensitive, trimmed, >= 3 chars).
    ['Lovelace2026!', ['lovelace'], 1, 'strength.weak'],
    ['AdaLovelace!', ['  ADA ', 'lovelace'], 0, 'strength.veryWeak'],
    // Short hints (< 3 chars) are ignored.
    ['Ab12!xyZ9', ['ab'], 2, 'strength.fair'],
  ] as const)('scores %j (hints %j) as %i (%s)', (password, hints, score, label) => {
    // Act
    const result = passwordStrength(password, hints)

    // Assert
    expect(result).toEqual({ score, label })
  })
})
