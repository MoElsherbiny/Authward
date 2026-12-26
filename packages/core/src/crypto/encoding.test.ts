import { describe, expect, it } from 'vitest'
import {
  base64UrlToBytes,
  bytesToBase64Url,
  bytesToHex,
  bytesToUtf8,
  utf8ToBytes,
} from './encoding'

describe('encoding', () => {
  it('round-trips UTF-8 text, including Arabic', () => {
    expect(bytesToUtf8(utf8ToBytes('مرحبا auth'))).toBe('مرحبا auth')
  })

  it('encodes hex with leading zeros', () => {
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe('000fff')
  })

  it('encodes base64url without padding or unsafe characters', () => {
    const bytes = new Uint8Array([251, 255, 191])

    expect(bytesToBase64Url(bytes)).toBe('-_-_')
  })

  it('round-trips random-length byte arrays through base64url', () => {
    for (let length = 0; length < 40; length++) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37) % 256)
      expect(base64UrlToBytes(bytesToBase64Url(bytes))).toEqual(bytes)
    }
  })

  it.each(['a', 'ab$c', 'abc==='])('rejects invalid base64url %s', (input) => {
    expect(base64UrlToBytes(input)).toBeNull()
  })
})
