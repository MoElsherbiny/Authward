import { describe, expect, it } from 'vitest'
import { createKeyring } from './keyring'
import { keyedHash, keyedHashes, seal, unseal } from './sealed'

const context = { keyring: createKeyring('a-test-secret-that-is-long-enough-for-authward') }
const other = { keyring: createKeyring('another-test-secret-that-is-long-enough-too') }

describe('seal and unseal', () => {
  it('opens what it sealed for the same purpose', async () => {
    // Arrange
    const sealed = await seal(context, 'tokens', 'access-token')

    // Act
    const opened = await unseal(context, 'tokens', sealed)

    // Assert
    expect(opened).toBe('access-token')
    expect(sealed).not.toContain('access-token')
  })

  it('refuses another purpose, another secret and a changed value', async () => {
    // Arrange
    const sealed = await seal(context, 'tokens', 'access-token')
    const [iv, data] = sealed.split('.')
    const changed = `${iv}.${data?.startsWith('A') ? 'B' : 'A'}${data?.slice(1)}`

    // Act
    const results = await Promise.all([
      unseal(context, 'state', sealed),
      unseal(other, 'tokens', sealed),
      unseal(context, 'tokens', changed),
    ])

    // Assert
    expect(results).toEqual([null, null, null])
  })

  it('returns null for text that is not a sealed value, extra segments, or wrong IV length', async () => {
    // Arrange
    const sealed = await seal(context, 'tokens', 'access-token')
    const [, data] = sealed.split('.')
    const badIv = 'AAAA' // 3 bytes, not 12

    // Act
    const results = await Promise.all(
      ['', 'only-one-part', '.data', 'iv.', '***.***', `${sealed}.extra`, `${badIv}.${data}`].map(
        (text) => unseal(context, 'tokens', text),
      ),
    )

    // Assert
    expect(results.every((result) => result === null)).toBe(true)
  })

  it('refuses padded or non-canonical base64url encodings', async () => {
    // Arrange
    const sealed = await seal(context, 'tokens', 'a')
    const [iv, data] = sealed.split('.')
    const paddedIv = `${iv}==.${data}`
    const paddedData = `${iv}.${data}=`
    const last = data?.at(-1) ?? 'A'
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const alt = alphabet[(alphabet.indexOf(last) + 1) % alphabet.length] ?? 'B'
    const nonCanonicalData = `${iv}.${data?.slice(0, -1)}${alt}`

    // Act
    const results = await Promise.all(
      [paddedIv, paddedData, nonCanonicalData].map((text) => unseal(context, 'tokens', text)),
    )

    // Assert
    expect(results).toEqual([null, null, null])
  })
})

describe('keyedHash', () => {
  it('gives the same hash for the same value and purpose only', async () => {
    // Act
    const first = await keyedHash(context, 'otp', '123456')
    const again = await keyedHash(context, 'otp', '123456')
    const purpose = await keyedHash(context, 'reset', '123456')
    const secret = await keyedHash(other, 'otp', '123456')

    // Assert
    expect(first).toBe(again)
    expect(new Set([first, purpose, secret]).size).toBe(3)
  })
})

describe('keyedHashes', () => {
  it('gives the current hash first and one for each retired secret', async () => {
    // Arrange
    const rotated = {
      keyring: createKeyring('another-test-secret-that-is-long-enough-too', [
        'a-test-secret-that-is-long-enough-for-authward',
      ]),
    }

    // Act
    const hashes = await keyedHashes(rotated, 'backup', '1234-5678')

    // Assert
    expect(hashes).toEqual([
      await keyedHash(other, 'backup', '1234-5678'),
      await keyedHash(context, 'backup', '1234-5678'),
    ])
  })
})
