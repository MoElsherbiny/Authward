import { describe, expect, it } from 'vitest'
import { base64UrlToBytes } from '../crypto/encoding'
import { createSessionToken, hashToken, SESSION_TOKEN_BYTES } from './token'

describe('session tokens', () => {
  it('makes 256-bit URL-safe tokens that never repeat', () => {
    // Act
    const tokens = Array.from({ length: 50 }, createSessionToken)

    // Assert
    expect(new Set(tokens).size).toBe(50)
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(base64UrlToBytes(token)?.length).toBe(SESSION_TOKEN_BYTES)
    }
  })

  it('hashes a token to a stable SHA-256 hex digest', async () => {
    // Act
    const hash = await hashToken('abc')

    // Assert
    expect(hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(await hashToken('abc')).toBe(hash)
  })
})
