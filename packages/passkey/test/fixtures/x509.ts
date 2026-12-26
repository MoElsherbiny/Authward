import { convertCertBufferToPEM } from '@simplewebauthn/server/helpers'

const enc = new TextEncoder()

const join = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

const derLen = (length: number): Uint8Array => {
  if (length < 0x80) return new Uint8Array([length])
  if (length < 0x100) return new Uint8Array([0x81, length])
  return new Uint8Array([0x82, length >> 8, length & 0xff])
}

const tlv = (tag: number, ...content: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const body = join(...content)
  return join(new Uint8Array([tag]), derLen(body.length), body)
}

const intBytes = (raw: Uint8Array): Uint8Array<ArrayBuffer> => {
  let start = 0
  while (start < raw.length - 1 && raw[start] === 0) start++
  const trimmed = raw.slice(start)
  return tlv(0x02, (trimmed[0] ?? 0) & 0x80 ? join(new Uint8Array([0]), trimmed) : trimmed)
}

const oid = (dotted: string): Uint8Array<ArrayBuffer> => {
  const nums = dotted.split('.').map(Number)
  const out: number[] = [(nums[0] ?? 0) * 40 + (nums[1] ?? 0)]
  for (const value of nums.slice(2)) {
    const bytes: number[] = [value & 0x7f]
    let rest = value >>> 7
    while (rest > 0) {
      bytes.unshift((rest & 0x7f) | 0x80)
      rest >>>= 7
    }
    out.push(...bytes)
  }
  return tlv(0x06, new Uint8Array(out))
}

const name = (cn: string): Uint8Array<ArrayBuffer> =>
  tlv(
    0x30,
    tlv(0x31, tlv(0x30, oid('2.5.4.6'), tlv(0x13, enc.encode('US')))),
    tlv(0x31, tlv(0x30, oid('2.5.4.10'), tlv(0x0c, enc.encode('Acme')))),
    tlv(0x31, tlv(0x30, oid('2.5.4.11'), tlv(0x0c, enc.encode('Authenticator Attestation')))),
    tlv(0x31, tlv(0x30, oid('2.5.4.3'), tlv(0x0c, enc.encode(cn)))),
  )

const ext = (id: string, value: Uint8Array, critical = false): Uint8Array<ArrayBuffer> =>
  tlv(0x30, oid(id), ...(critical ? [tlv(0x01, new Uint8Array([0xff]))] : []), tlv(0x04, value))

const ecdsaSha256 = tlv(0x30, oid('1.2.840.10045.4.3.2'))

async function signCert(
  tbs: Uint8Array<ArrayBuffer>,
  signer: CryptoKey,
): Promise<Uint8Array<ArrayBuffer>> {
  const raw = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, tbs),
  )
  const derSig = tlv(0x30, intBytes(raw.slice(0, 32)), intBytes(raw.slice(32)))
  return tlv(0x30, tbs, ecdsaSha256, tlv(0x03, new Uint8Array([0]), derSig))
}

const uuidBytes = (uuid: string): Uint8Array<ArrayBuffer> => {
  const hex = uuid.replace(/-/g, '')
  const out = new Uint8Array(16)
  for (let i = 0; i < 16; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

export interface TestCa {
  readonly pem: string
  readonly der: Uint8Array<ArrayBuffer>
  readonly signLeaf: (opts?: {
    readonly aaguid?: string
    readonly criticalAaguid?: boolean
    readonly cn?: string
  }) => Promise<Uint8Array<ArrayBuffer>>
}

let nextSerial = 1

export async function createTestCa(cn = 'Test Attestation Root'): Promise<TestCa> {
  const caKeys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const caSpki = new Uint8Array(await crypto.subtle.exportKey('spki', caKeys.publicKey))
  const caName = name(cn)
  const validity = tlv(
    0x30,
    tlv(0x17, enc.encode('250101000000Z')),
    tlv(0x17, enc.encode('350101000000Z')),
  )
  const caExts = tlv(
    0xa3,
    tlv(
      0x30,
      ext('2.5.29.19', tlv(0x30, tlv(0x01, new Uint8Array([0xff]))), true),
      ext('2.5.29.15', tlv(0x03, new Uint8Array([2, 0x04])), true),
    ),
  )
  const caTbs = tlv(
    0x30,
    tlv(0xa0, intBytes(new Uint8Array([2]))),
    intBytes(new Uint8Array([nextSerial++])),
    ecdsaSha256,
    caName,
    validity,
    caName,
    caSpki,
    caExts,
  )
  const der = await signCert(caTbs, caKeys.privateKey)
  return {
    der,
    pem: convertCertBufferToPEM(der),
    async signLeaf(opts = {}): Promise<Uint8Array<ArrayBuffer>> {
      const leafKeys = await crypto.subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' },
        true,
        ['sign', 'verify'],
      )
      const leafSpki = new Uint8Array(await crypto.subtle.exportKey('spki', leafKeys.publicKey))
      const leafExtList = [ext('2.5.29.19', tlv(0x30), true)]
      if (opts.aaguid) {
        leafExtList.push(
          ext(
            '1.3.6.1.4.1.45724.1.1.4',
            tlv(0x04, uuidBytes(opts.aaguid)),
            opts.criticalAaguid === true,
          ),
        )
      }
      const leafTbs = tlv(
        0x30,
        tlv(0xa0, intBytes(new Uint8Array([2]))),
        intBytes(new Uint8Array([nextSerial++])),
        ecdsaSha256,
        caName,
        validity,
        name(opts.cn ?? 'Test Authenticator Leaf'),
        leafSpki,
        tlv(0xa3, tlv(0x30, ...leafExtList)),
      )
      return signCert(leafTbs, caKeys.privateKey)
    },
  }
}
