import { bytesToHex, timingSafeEqual, utf8ToBytes } from '@authward/core'

/** Seconds a signature is accepted for, the same as Stripe's own libraries. */
const TOLERANCE = 300

interface Parsed {
  readonly timestamp: string
  readonly signatures: readonly string[]
}

/**
 * Reads `t=…,v1=…,v1=…`. Other entries are ignored: `v0` marks test signatures, and the rest are
 * notes that nothing signs.
 */
function parseHeader(header: string): Parsed | null {
  const entries = header.split(',').map((entry) => {
    const at = entry.indexOf('=')
    return [entry.slice(0, at).trim(), entry.slice(at + 1).trim()] as const
  })
  const timestamp = entries.find(([name]) => name === 't')?.[1]
  const signatures = entries.filter(([name]) => name === 'v1').map(([, value]) => value)
  return timestamp && /^\d{1,12}$/.test(timestamp) ? { timestamp, signatures } : null
}

async function hmac(secret: string, message: string): Promise<string> {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('raw', utf8ToBytes(secret), algorithm, false, ['sign'])
  return bytesToHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8ToBytes(message))))
}

/**
 * Whether Stripe signed this exact body with one of the secrets, within five minutes of `now`.
 * @param payload the request body as it arrived, before any JSON parsing
 */
export async function verifyStripeSignature(input: {
  readonly payload: string
  readonly header: string | null
  readonly secrets: readonly string[]
  readonly now: Date
}): Promise<boolean> {
  const parsed = input.header ? parseHeader(input.header) : null
  if (!parsed) return false
  let valid = false
  for (const secret of input.secrets) {
    const expected = utf8ToBytes(await hmac(secret, `${parsed.timestamp}.${input.payload}`))
    for (const signature of parsed.signatures)
      if (timingSafeEqual(expected, utf8ToBytes(signature))) valid = true
  }
  const age = Math.abs(input.now.getTime() / 1000 - Number(parsed.timestamp))
  return valid && age <= TOLERANCE
}
