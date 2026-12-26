import { createPrivateKey, X509Certificate } from 'node:crypto'
import { AuthwardError } from '@authward/core'
import type { SamlSigningKey } from './types'

const MIN_RSA_BITS = 2048

function fail(message: string): never {
  throw new AuthwardError('INVALID_OPTIONS', { message: `saml: signingKeys ${message}` })
}

function checkKey({ privateKey, certificate }: SamlSigningKey): SamlSigningKey {
  let matches = false
  let strong = false
  try {
    const key = createPrivateKey(privateKey)
    strong =
      key.asymmetricKeyType === 'rsa' &&
      (key.asymmetricKeyDetails?.modulusLength ?? 0) >= MIN_RSA_BITS
    matches = new X509Certificate(certificate).checkPrivateKey(key)
  } catch {
    // The reason could quote the key, so only that it failed is said.
    fail('need a private key and a certificate in PEM, without a passphrase.')
  }
  if (!strong) fail(`must be RSA keys of at least ${MIN_RSA_BITS} bits.`)
  if (!matches) fail('hold a certificate that does not belong to its private key.')
  return { privateKey, certificate }
}

/**
 * Checks this app's signing keys at start-up. The first one signs; the certificates of all are
 * published, so identity providers can learn a new key before it is used.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function checkSigningKeys(keys: readonly SamlSigningKey[]): readonly SamlSigningKey[] {
  if (keys.length > 3) fail('can hold at most 3 keys.')
  return keys.map(checkKey)
}
