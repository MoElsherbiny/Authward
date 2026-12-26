import { describe, expect, it } from 'vitest'
import { bytesToHex, utf8ToBytes } from './encoding'
import { createKeyring } from './keyring'

const SECRET = 'a-test-secret-that-is-long-enough-for-authward'

describe('createKeyring', () => {
  it('derives 32 bytes that stay the same for one purpose', async () => {
    const keyring = createKeyring(SECRET)

    const first = await keyring.bits('cookie')
    const second = await createKeyring(SECRET).bits('cookie')

    expect(first).toHaveLength(32)
    expect(bytesToHex(first)).toBe(bytesToHex(second))
  })

  it('derives different keys for different purposes and secrets', async () => {
    const keyring = createKeyring(SECRET)

    const cookie = bytesToHex(await keyring.bits('cookie'))
    const token = bytesToHex(await keyring.bits('token'))
    const other = bytesToHex(await createKeyring(`${SECRET}-x`).bits('cookie'))

    expect(new Set([cookie, token, other]).size).toBe(3)
  })

  it('makes an HMAC key that signs and verifies', async () => {
    const key = await createKeyring(SECRET).hmacKey('cookie')
    const data = utf8ToBytes('session-token')

    const signature = await crypto.subtle.sign('HMAC', key, data)

    expect(await crypto.subtle.verify('HMAC', key, signature, data)).toBe(true)
  })

  it('makes an AES-GCM key that encrypts and decrypts', async () => {
    const key = await createKeyring(SECRET).aesKey('encryption')
    const iv = new Uint8Array(12)

    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8ToBytes('hi'))
    const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed)

    expect(new TextDecoder().decode(opened)).toBe('hi')
  })

  it('lists the current key first, then each retired one, without repeats', async () => {
    // Arrange
    const keyring = createKeyring(SECRET, [`${SECRET}-old`, SECRET])
    const data = utf8ToBytes('value')

    // Act
    const keys = await keyring.hmacKeys('cookie')
    const aes = await keyring.aesKeys('encryption')
    const signature = await crypto.subtle.sign('HMAC', await keyring.hmacKey('cookie'), data)

    // Assert
    expect(keys).toHaveLength(2)
    expect(aes).toHaveLength(2)
    expect(await crypto.subtle.verify('HMAC', keys[0] as CryptoKey, signature, data)).toBe(true)
    expect(await crypto.subtle.verify('HMAC', keys[1] as CryptoKey, signature, data)).toBe(false)
  })
})
