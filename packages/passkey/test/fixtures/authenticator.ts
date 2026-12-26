import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { isoBase64URL, isoCBOR } from '@simplewebauthn/server/helpers'

const encoder = new TextEncoder()

const sha256 = async (data: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>))

const concat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

const uint32 = (value: number): Uint8Array => {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value)
  return out
}

/** WebCrypto signs ECDSA as r||s; WebAuthn wants DER. */
function toDer(raw: Uint8Array): Uint8Array {
  const integer = (bytes: Uint8Array): Uint8Array => {
    let start = 0
    while (start < bytes.length - 1 && bytes[start] === 0) start++
    let trimmed = bytes.slice(start)
    if ((trimmed[0] ?? 0) & 0x80) trimmed = concat(new Uint8Array([0]), trimmed)
    return concat(new Uint8Array([0x02, trimmed.length]), trimmed)
  }
  const body = concat(integer(raw.slice(0, 32)), integer(raw.slice(32)))
  return concat(new Uint8Array([0x30, body.length]), body)
}

/** Options for one prompt answer. */
export interface Answer {
  /** The user passed a PIN or fingerprint check. Default true. */
  readonly userVerified?: boolean
  /** The user touched the authenticator. False for a passkey the browser adds by itself. */
  readonly userPresent?: boolean
  /** WebAuthn Backup Eligibility (BE) flag. Default false (`singleDevice`). */
  readonly backupEligible?: boolean
  /** Answer for another origin, as a phishing site would. */
  readonly origin?: string
  /** Sign a different challenge than the one asked. */
  readonly challenge?: string
}

/**
 * A software passkey: a P-256 key that answers WebAuthn prompts the way a real
 * authenticator does, with `none` attestation and a signature counter.
 */
export async function softAuthenticator(origin: string, rpID: string, idLength = 16) {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey)
  const rawId = crypto.getRandomValues(new Uint8Array(idLength))
  const id = isoBase64URL.fromBuffer(rawId)
  const rpIdHash = await sha256(encoder.encode(rpID))
  let counter = 0

  const clientData = (type: string, challenge: string, answer: Answer): Uint8Array<ArrayBuffer> =>
    encoder.encode(
      JSON.stringify({
        type,
        challenge: answer.challenge ?? challenge,
        origin: answer.origin ?? origin,
        crossOrigin: false,
      }),
    )
  const flags = (answer: Answer, extra = 0): Uint8Array =>
    new Uint8Array([
      (answer.userPresent === false ? 0 : 0x01) |
        (answer.userVerified === false ? 0 : 0x04) |
        (answer.backupEligible === true ? 0x08 : 0) |
        extra,
    ])

  return {
    id,
    /** Answers `navigator.credentials.create()`. */
    create(
      options: PublicKeyCredentialCreationOptionsJSON,
      answer: Answer = {},
    ): RegistrationResponseJSON {
      const cose = isoCBOR.encode(
        new Map<number, number | Uint8Array>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, isoBase64URL.toBuffer(jwk.x ?? '')],
          [-3, isoBase64URL.toBuffer(jwk.y ?? '')],
        ]),
      )
      const authData = concat(
        rpIdHash,
        flags(answer, 0x40),
        uint32(counter),
        new Uint8Array(16),
        new Uint8Array([rawId.length >> 8, rawId.length & 0xff]),
        rawId,
        cose,
      )
      const attestation = isoCBOR.encode(
        new Map<string, unknown>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', authData],
        ]) as never,
      )
      return {
        id,
        rawId: id,
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: isoBase64URL.fromBuffer(
            clientData('webauthn.create', options.challenge, answer),
          ),
          attestationObject: isoBase64URL.fromBuffer(attestation),
          transports: ['internal'],
        },
      }
    },
    /** Answers `navigator.credentials.get()`. */
    async get(
      options: PublicKeyCredentialRequestOptionsJSON,
      answer: Answer = {},
    ): Promise<AuthenticationResponseJSON> {
      counter += 1
      const data = clientData('webauthn.get', options.challenge, answer)
      const authData = concat(rpIdHash, flags(answer), uint32(counter))
      const signed = concat(authData, await sha256(data))
      const raw = new Uint8Array(
        await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, signed),
      )
      return {
        id,
        rawId: id,
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: isoBase64URL.fromBuffer(data as Uint8Array<ArrayBuffer>),
          authenticatorData: isoBase64URL.fromBuffer(authData),
          signature: isoBase64URL.fromBuffer(toDer(raw) as Uint8Array<ArrayBuffer>),
        },
      }
    },
    /** Rolls the counter back, as a cloned authenticator would. */
    rewind(): void {
      counter = 0
    },
  }
}
