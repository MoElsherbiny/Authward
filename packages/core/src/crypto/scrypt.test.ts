import { describe, expect, it } from 'vitest'
import { bytesToHex, utf8ToBytes } from './encoding'
import { findNativeScrypt } from './native-scrypt'
import { randomBytes } from './random'
import { scrypt, scryptPortable } from './scrypt'

describe('scrypt', () => {
  it('matches the RFC 7914 test vectors', async () => {
    // Arrange
    const empty = new Uint8Array(0)
    // Act
    const first = await scrypt('', empty, { N: 16, r: 1, p: 1, dkLen: 64 })
    const second = await scrypt('password', utf8ToBytes('NaCl'), {
      N: 1024,
      r: 8,
      p: 16,
      dkLen: 64,
    })
    // Assert
    expect(bytesToHex(first)).toBe(
      '77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906',
    )
    expect(bytesToHex(second)).toBe(
      'fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640',
    )
  })

  it('matches the RFC 7914 vector at the default cost', async () => {
    // Arrange
    const salt = utf8ToBytes('SodiumChloride')
    // Act
    const key = await scrypt('pleaseletmein', salt, { N: 16384, r: 8, p: 1, dkLen: 64 })
    // Assert
    expect(bytesToHex(key)).toBe(
      '7023bdcb3afd7348461c06cd81fd38ebfda8fbba904f8e3ea9b543f6545da1f2d5432955613f0fcf62d49705242a9af9e61e85dc0d651e40dfcf017b45575887',
    )
  })

  it('refuses unsafe settings', async () => {
    // Arrange
    const salt = new Uint8Array(16)
    // Act and assert
    await expect(scrypt('x', salt, { N: 1000, r: 8, p: 1, dkLen: 32 })).rejects.toThrow(
      'power of two',
    )
    await expect(scrypt('x', salt, { N: 16, r: 0, p: 1, dkLen: 32 })).rejects.toThrow('r and p')
    await expect(scrypt('x', salt, { N: 16, r: 1, p: 1, dkLen: 8 })).rejects.toThrow('dkLen')
    await expect(scrypt('x', salt, { N: 2 ** 20, r: 8, p: 1, dkLen: 32 })).rejects.toThrow('256 MB')
  })

  it('uses the native scrypt on Node.js', () => {
    // Arrange, act and assert
    expect(findNativeScrypt()).toBeTypeOf('function')
  })

  it('gives the same bytes from the portable and the native version', async () => {
    // Arrange
    const empty = new Uint8Array(0)
    const salt = randomBytes(16)
    const params = { N: 1024, r: 8, p: 3, dkLen: 32 }
    // Act
    const vector = await scryptPortable('', empty, { N: 16, r: 1, p: 1, dkLen: 64 })
    const portable = await scryptPortable('pässword', salt, params)
    const native = await scrypt('pässword', salt, params)
    // Assert
    expect(bytesToHex(vector).slice(0, 16)).toBe('77d6576238657b20')
    expect(bytesToHex(native)).toBe(bytesToHex(portable))
  })
})
