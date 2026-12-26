import { describe, expect, it } from 'vitest'
import { bytesToUtf8, base64UrlToBytes as decode, utf8ToBytes } from '../crypto/encoding'
import { appleClientSecret } from './apple-secret'

async function keyPair() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  const b64 = btoa(String.fromCharCode(...der))
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64.match(/.{1,64}/g)?.join('\n')}\n-----END PRIVATE KEY-----`
  return { pem, publicKey: pair.publicKey }
}

const base64UrlToBytes = (text: string): Uint8Array<ArrayBuffer> => {
  const bytes = decode(text)
  if (!bytes) throw new Error('not base64url')
  return bytes
}

describe('appleClientSecret', () => {
  it('signs a short-lived ES256 JWT that Apple can verify', async () => {
    // Arrange
    const { pem, publicKey } = await keyPair()
    const now = Date.UTC(2026, 11, 20)

    // Act
    const jwt = await appleClientSecret(
      { teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: pem },
      'com.example.web',
      now,
    )

    // Assert
    const [header = '', payload = '', signature = ''] = jwt.split('.')
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      base64UrlToBytes(signature),
      utf8ToBytes(`${header}.${payload}`),
    )
    expect(valid).toBe(true)
    expect(JSON.parse(bytesToUtf8(base64UrlToBytes(header)))).toEqual({
      alg: 'ES256',
      kid: 'KEY1234567',
    })
    expect(JSON.parse(bytesToUtf8(base64UrlToBytes(payload)))).toEqual({
      iss: 'TEAM123456',
      iat: now / 1000,
      exp: now / 1000 + 300,
      aud: 'https://appleid.apple.com',
      sub: 'com.example.web',
    })
  })

  it('rejects a key that is not a PEM', async () => {
    // Arrange
    const key = { teamId: 't', keyId: 'k', privateKey: '-----BEGIN PRIVATE KEY-----\n%%%\n' }

    // Act
    const result = appleClientSecret(key, 'id', Date.now())

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
  })
})
