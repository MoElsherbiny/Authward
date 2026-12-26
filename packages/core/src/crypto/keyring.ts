import { utf8ToBytes } from './encoding'

/** The purposes Authward derives separate keys for. */
export type KeyPurpose = 'cookie' | 'token' | 'encryption' | (string & {})

/** Derives purpose-bound key material from the Authward secret and any retired secrets. */
export interface Keyring {
  /** 32 bytes of key material for one purpose. Cached per purpose. */
  bits(purpose: KeyPurpose): Promise<Uint8Array<ArrayBuffer>>
  /** An HMAC-SHA-256 key for signing, for example cookies. */
  hmacKey(purpose: KeyPurpose): Promise<CryptoKey>
  /** An AES-GCM 256-bit key for encrypting, for example OAuth tokens. */
  aesKey(purpose: KeyPurpose): Promise<CryptoKey>
  /** HMAC keys to check signatures with: the current secret's first, then retired ones. */
  hmacKeys(purpose: KeyPurpose): Promise<CryptoKey[]>
  /** AES-GCM keys to decrypt with: the current secret's first, then retired ones. */
  aesKeys(purpose: KeyPurpose): Promise<CryptoKey[]>
}

type SingleKeyring = Pick<Keyring, 'bits' | 'hmacKey' | 'aesKey'>

const SALT = utf8ToBytes('authward/v1')

/**
 * Creates a keyring that derives a separate key per purpose with HKDF-SHA-256,
 * so a leaked key for one purpose reveals nothing about the others.
 *
 * New signatures and ciphertexts always use `secret`. Values made with a secret in
 * `previous` still verify and decrypt, so the secret can be rotated without signing
 * everyone out. Before you remove a retired secret, run `npx @authward/cli reseal`: long-lived
 * values such as two-factor secrets do not move to the new secret on their own.
 */
export function createKeyring(secret: string, previous: readonly string[] = []): Keyring {
  const current = singleKeyring(secret)
  const all = [current, ...previous.filter((value) => value !== secret).map(singleKeyring)]
  return {
    ...current,
    hmacKeys: (purpose) => Promise.all(all.map((ring) => ring.hmacKey(purpose))),
    aesKeys: (purpose) => Promise.all(all.map((ring) => ring.aesKey(purpose))),
  }
}

function singleKeyring(secret: string): SingleKeyring {
  const master = crypto.subtle.importKey('raw', utf8ToBytes(secret), 'HKDF', false, ['deriveBits'])
  const cache = new Map<string, Promise<Uint8Array<ArrayBuffer>>>()

  const bits = (purpose: KeyPurpose): Promise<Uint8Array<ArrayBuffer>> => {
    let derived = cache.get(purpose)
    if (!derived) {
      derived = master.then(async (key) => {
        const info = utf8ToBytes(`authward:${purpose}`)
        const buffer = await crypto.subtle.deriveBits(
          { name: 'HKDF', hash: 'SHA-256', salt: SALT, info },
          key,
          256,
        )
        return new Uint8Array(buffer)
      })
      cache.set(purpose, derived)
    }
    return derived
  }

  /** Importing a key takes longer than using it, so each one is imported once. */
  const imported = (load: (raw: Uint8Array<ArrayBuffer>) => Promise<CryptoKey>) => {
    const keys = new Map<string, Promise<CryptoKey>>()
    return (purpose: KeyPurpose): Promise<CryptoKey> => {
      const key = keys.get(purpose) ?? bits(purpose).then(load)
      keys.set(purpose, key)
      return key
    }
  }

  return {
    bits,
    hmacKey: imported((raw) =>
      crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, [
        'sign',
        'verify',
      ]),
    ),
    aesKey: imported((raw) =>
      crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']),
    ),
  }
}
