import { timingSafeEqual, utf8ToBytes } from '@authward/core'

/** Settings for time-based codes (RFC 6238). The defaults work with every common app. */
export interface TotpSettings {
  /** Digits per code. Default 6. */
  readonly digits: number
  /** Seconds each code lasts. Default 30. */
  readonly period: number
  /** Steps before and after now that still count, for clock drift. Default 1. */
  readonly window: number
}

/** The defaults authenticator apps expect. */
export const DEFAULT_TOTP: TotpSettings = { digits: 6, period: 30, window: 1 }

async function hotp(secret: Uint8Array<ArrayBuffer>, counter: number, digits: number) {
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-1' }, false, [
    'sign',
  ])
  const message = new DataView(new ArrayBuffer(8))
  message.setUint32(0, Math.floor(counter / 2 ** 32))
  message.setUint32(4, counter >>> 0)
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, message.buffer))
  const offset = (mac[mac.length - 1] as number) & 15
  const view = new DataView(mac.buffer, offset, 4)
  const code = (view.getUint32(0) & 0x7fffffff) % 10 ** digits
  return code.toString().padStart(digits, '0')
}

/** The code for a moment in time. */
export function totpCode(
  secret: Uint8Array<ArrayBuffer>,
  at: number,
  settings: TotpSettings = DEFAULT_TOTP,
): Promise<string> {
  return hotp(secret, Math.floor(at / 1000 / settings.period), settings.digits)
}

/**
 * Checks a code against the steps around `at`, in constant time per step.
 * @returns the matching time step, so a caller can refuse a code used twice
 */
export async function verifyTotp(
  secret: Uint8Array<ArrayBuffer>,
  code: string,
  at: number,
  settings: TotpSettings = DEFAULT_TOTP,
): Promise<number | null> {
  if (!new RegExp(`^\\d{${settings.digits}}$`).test(code)) return null
  const step = Math.floor(at / 1000 / settings.period)
  let match: number | null = null
  for (let delta = -settings.window; delta <= settings.window; delta++) {
    const expected = await hotp(secret, step + delta, settings.digits)
    if (timingSafeEqual(utf8ToBytes(expected), utf8ToBytes(code))) match = step + delta
  }
  return match
}

/** The `otpauth://` link an authenticator app reads from a QR code. */
export function totpURI(input: {
  readonly issuer: string
  readonly account: string
  readonly secret: string
  readonly settings?: TotpSettings
}): string {
  const settings = input.settings ?? DEFAULT_TOTP
  const label = encodeURIComponent(`${input.issuer}:${input.account}`)
  const params = new URLSearchParams({
    secret: input.secret,
    issuer: input.issuer,
    algorithm: 'SHA1',
    digits: String(settings.digits),
    period: String(settings.period),
  })
  return `otpauth://totp/${label}?${params.toString()}`
}
