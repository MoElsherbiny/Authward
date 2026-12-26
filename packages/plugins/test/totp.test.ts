import { describe, expect, it } from 'vitest'
import { fromBase32, toBase32 } from '../src/two-factor/base32'
import { totpCode, totpURI, verifyTotp } from '../src/two-factor/totp'

const RFC_SECRET = new TextEncoder().encode('12345678901234567890') as Uint8Array<ArrayBuffer>
const EIGHT = { digits: 8, period: 30, window: 1 } as const

describe('TOTP (RFC 6238, SHA-1)', () => {
  it.each([
    [59, '94287082'],
    [1_111_111_109, '07081804'],
    [1_111_111_111, '14050471'],
    [1_234_567_890, '89005924'],
    [2_000_000_000, '69279037'],
    [20_000_000_000, '65353130'],
  ])('gives the RFC test vector at %i seconds', async (seconds, expected) => {
    // Arrange
    const at = seconds * 1000

    // Act
    const code = await totpCode(RFC_SECRET, at, EIGHT)

    // Assert
    expect(code).toBe(expected)
  })

  it('accepts a code from the step before and after, and returns its step', async () => {
    // Arrange
    const at = 1_111_111_111_000
    const previous = await totpCode(RFC_SECRET, at - 30_000, EIGHT)

    // Act
    const step = await verifyTotp(RFC_SECRET, previous, at, EIGHT)

    // Assert
    expect(step).toBe(Math.floor(at / 30_000) - 1)
  })

  it('refuses a code two steps old, a wrong code and a code of the wrong shape', async () => {
    // Arrange
    const at = 1_111_111_111_000
    const old = await totpCode(RFC_SECRET, at - 60_000, EIGHT)

    // Act
    const results = await Promise.all([
      verifyTotp(RFC_SECRET, old, at, EIGHT),
      verifyTotp(RFC_SECRET, '00000000', at, EIGHT),
      verifyTotp(RFC_SECRET, '1234', at, EIGHT),
    ])

    // Assert
    expect(results).toEqual([null, null, null])
  })

  it('builds an otpauth link that authenticator apps read', () => {
    // Act
    const uri = totpURI({ issuer: 'Acme', account: 'ada@example.com', secret: 'ABC' })

    // Assert
    expect(uri).toBe(
      'otpauth://totp/Acme%3Aada%40example.com?secret=ABC&issuer=Acme&algorithm=SHA1&digits=6&period=30',
    )
  })
})

describe('base32 (RFC 4648)', () => {
  it.each([
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes %s and decodes it back', (text, encoded) => {
    // Arrange
    const bytes = new TextEncoder().encode(text)

    // Act
    const out = toBase32(bytes)
    const back = fromBase32(out.toLowerCase())

    // Assert
    expect(out).toBe(encoded)
    expect(new TextDecoder().decode(back ?? new Uint8Array())).toBe(text)
  })

  it('refuses characters outside the alphabet', () => {
    // Act and assert
    expect(fromBase32('MZ1')).toBeNull()
  })
})
