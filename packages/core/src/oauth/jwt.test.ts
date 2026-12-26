import { describe, expect, it } from 'vitest'
import { bytesToBase64Url, utf8ToBytes } from '../crypto/encoding'
import { decodeJwt, isSupportedAlgorithm, verifySignature } from './jwt'

const part = (value: unknown): string => bytesToBase64Url(utf8ToBytes(JSON.stringify(value)))

async function signedToken(alg: string): Promise<{ token: string; jwk: JsonWebKey }> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const input = `${part({ alg, typ: 'JWT' })}.${part({ sub: '42' })}`
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    pair.privateKey,
    utf8ToBytes(input),
  )
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  return { token: `${input}.${bytesToBase64Url(new Uint8Array(signature))}`, jwk }
}

describe('decodeJwt', () => {
  it('reads the header and payload', () => {
    // Arrange
    const token = `${part({ alg: 'RS256' })}.${part({ sub: '1' })}.c2ln`

    // Act
    const decoded = decodeJwt(token)

    // Assert
    expect(decoded.header).toEqual({ alg: 'RS256' })
    expect(decoded.payload).toEqual({ sub: '1' })
  })

  it.each([
    ['a token that is too long', `${'a'.repeat(16_385)}`],
    ['too few parts', `${part({})}.${part({})}`],
    ['too many parts', `${part({})}.${part({})}.c2ln.extra`],
    ['an empty header', `.${part({})}.c2ln`],
    ['a signature that is not base64url', `${part({})}.${part({})}.***`],
    ['a header that is not JSON', `bm90LWpzb24.${part({})}.c2ln`],
    ['a payload that is an array', `${part({})}.${part([1])}.c2ln`],
    ['a payload that is null', `${part({})}.${part(null)}.c2ln`],
    ['a part that is not base64url', `${part({})}.***.c2ln`],
    ['a padded signature', `${part({})}.${part({})}.c2ln=`],
    ['a padded header', `${part({})}=.${part({})}.c2ln`],
    ['non-zero trailing bits in the signature', `${part({})}.${part({})}.AB`],
  ])('refuses %s', (_name, token) => {
    // Act and Assert
    expect(() => decodeJwt(token)).toThrowError(
      expect.objectContaining({ code: 'INVALID_ID_TOKEN' }),
    )
  })
})

describe('verifySignature', () => {
  it('accepts a good signature and refuses a changed payload', async () => {
    // Arrange
    const { token, jwk } = await signedToken('ES256')
    const [header, , signature] = token.split('.')
    const changed = `${header}.${part({ sub: '43' })}.${signature}`

    // Act
    const good = await verifySignature(decodeJwt(token), jwk)
    const bad = await verifySignature(decodeJwt(changed), jwk)

    // Assert
    expect(good).toBe(true)
    expect(bad).toBe(false)
  })

  it('refuses none, HMAC, unknown algorithms and a key that does not fit', async () => {
    // Arrange
    const { token, jwk } = await signedToken('ES256')
    const none = await signedToken('none')
    const hmac = await signedToken('HS256')
    const rsaKey: JsonWebKey = { kty: 'RSA', n: 'AQAB', e: 'AQAB' }

    // Act
    const results = await Promise.all([
      verifySignature(decodeJwt(none.token), none.jwk),
      verifySignature(decodeJwt(hmac.token), hmac.jwk),
      verifySignature(decodeJwt(token), rsaKey),
      verifySignature(decodeJwt(token), { ...jwk, x: 'broken' }),
    ])

    // Assert
    expect(results).toEqual([false, false, false, false])
    expect(isSupportedAlgorithm('EdDSA')).toBe(true)
    expect(isSupportedAlgorithm(256)).toBe(false)
  })
})
