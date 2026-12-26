import { bytesToBase64Url, utf8ToBytes } from '../crypto/encoding'
import { AuthwardError } from '../domain/errors'

/** What Apple needs to sign the client secret. Find them in your Apple developer account. */
export interface AppleKey {
  /** Your 10-character Team ID. */
  readonly teamId: string
  /** The Key ID of the Sign in with Apple key. */
  readonly keyId: string
  /** The `.p8` key file's contents, a PKCS #8 PEM. Keep it in a secret store. */
  readonly privateKey: string
}

/** Apple allows up to six months. Short secrets limit what a leaked one can do. */
const LIFETIME_S = 300

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '')
  try {
    return Uint8Array.from(atob(body), (char) => char.charCodeAt(0))
  } catch (cause) {
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'apple: privateKey is not a PEM.',
      cause,
    })
  }
}

const part = (value: unknown): string => bytesToBase64Url(utf8ToBytes(JSON.stringify(value)))

/**
 * Makes the short-lived ES256 JWT Apple takes as the client secret.
 * @param now the current time, in milliseconds
 */
export async function appleClientSecret(
  key: AppleKey,
  clientId: string,
  now: number,
): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(key.privateKey),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const iat = Math.floor(now / 1000)
  const input = `${part({ alg: 'ES256', kid: key.keyId })}.${part({
    iss: key.teamId,
    iat,
    exp: iat + LIFETIME_S,
    aud: 'https://appleid.apple.com',
    sub: clientId,
  })}`
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    cryptoKey,
    utf8ToBytes(input),
  )
  return `${input}.${bytesToBase64Url(new Uint8Array(signature))}`
}
