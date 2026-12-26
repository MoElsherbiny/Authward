/** The crypto the PKCE pair needs. Hermes has `getRandomValues`; pass `expo-crypto` for SHA-256. */
export interface PkceCrypto {
  getRandomValues(array: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>
  sha256(data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer | Uint8Array>
}

/** The parts of `expo-crypto` used here: pass `import * as Crypto from 'expo-crypto'`. */
export interface ExpoCryptoModule {
  getRandomValues(array: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>
  digest(algorithm: string, data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>
  readonly CryptoDigestAlgorithm: { readonly SHA256: string }
}

/** Uses `expo-crypto`, which works in Expo Go and on every platform. */
export function expoCrypto(module: ExpoCryptoModule): PkceCrypto {
  return {
    getRandomValues: (array) => module.getRandomValues(array),
    sha256: (data) => module.digest(module.CryptoDigestAlgorithm.SHA256, data),
  }
}

/** Uses the Web Crypto API on `globalThis.crypto`, where the runtime has `subtle`. */
export function webCrypto(): PkceCrypto {
  return {
    getRandomValues: (array) => globalThis.crypto.getRandomValues(array),
    sha256: (data) => globalThis.crypto.subtle.digest('SHA-256', data),
  }
}

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A PKCE verifier and its S256 challenge (RFC 7636). The verifier never leaves the app. */
export interface PkcePair {
  readonly verifier: string
  readonly challenge: string
}

/** Makes a fresh verifier from 32 random bytes and its S256 challenge. */
export async function createPkcePair(crypto: PkceCrypto): Promise<PkcePair> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.sha256(new Uint8Array(new TextEncoder().encode(verifier)))
  return { verifier, challenge: base64Url(new Uint8Array(digest)) }
}
