import { describe, expect, it } from 'vitest'
import { createKeyring } from '../crypto/keyring'
import { signValue, verifySignedValue } from './signing'

const keyring = createKeyring('k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM')

describe('signValue and verifySignedValue', () => {
  it('round-trips a signed value', async () => {
    // Arrange
    const key = await keyring.hmacKey('cookie')

    // Act
    const signed = await signValue('token.with.dots', key)

    // Assert
    expect(await verifySignedValue(signed, key)).toBe('token.with.dots')
  })

  it('rejects a changed value or signature', async () => {
    // Arrange
    const key = await keyring.hmacKey('cookie')
    const signed = await signValue('abc', key)
    const [, signature = ''] = signed.split('.')
    // The first character: the last one carries spare bits, and may already be the new letter.
    const changed = `${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`

    // Act and assert
    expect(await verifySignedValue(`abd.${signature}`, key)).toBeNull()
    expect(await verifySignedValue(`abc.${changed}`, key)).toBeNull()
  })

  it('rejects a value signed with another purpose key', async () => {
    // Arrange
    const signed = await signValue('abc', await keyring.hmacKey('cookie-cache'))

    // Act
    const result = await verifySignedValue(signed, await keyring.hmacKey('cookie'))

    // Assert
    expect(result).toBeNull()
  })

  it('rejects values with no signature or a malformed one', async () => {
    const key = await keyring.hmacKey('cookie')
    expect(await verifySignedValue('nosignature', key)).toBeNull()
    expect(await verifySignedValue('.onlysig', key)).toBeNull()
    expect(await verifySignedValue('abc.!!!', key)).toBeNull()
    expect(await verifySignedValue('abc.c2hvcnQ', key)).toBeNull()
  })

  it('rejects a correct signature over an empty value', async () => {
    // Arrange
    const key = await keyring.hmacKey('cookie')
    const signed = await signValue('', key)

    // Act and assert
    expect(signed.startsWith('.')).toBe(true)
    expect(await verifySignedValue(signed, key)).toBeNull()
  })

  it('rejects a second spelling of the same signature bytes', async () => {
    // Arrange: 32 bytes take 43 base64url characters, so the last one carries 2 spare bits.
    const key = await keyring.hmacKey('cookie')
    const signed = await signValue('abc', key)
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const last = alphabet.indexOf(signed.slice(-1))
    const respelled = `${signed.slice(0, -1)}${alphabet[last ^ 1]}`

    // Act and assert
    expect(respelled).not.toBe(signed)
    expect(await verifySignedValue(respelled, key)).toBeNull()
  })
})
