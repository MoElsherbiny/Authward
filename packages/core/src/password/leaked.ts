import { bytesToHex, utf8ToBytes } from '../crypto/encoding'

/** Settings for the Have I Been Pwned check. */
export interface LeakCheckOptions {
  /** The fetch to use. Default the global `fetch`. */
  readonly fetch?: typeof fetch
  /** Give up after this many milliseconds and allow the password. Default 3000. */
  readonly timeoutMs?: number
}

const RANGE_URL = 'https://api.pwnedpasswords.com/range/'

async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', utf8ToBytes(text))
  return bytesToHex(new Uint8Array(digest)).toUpperCase()
}

function foundIn(body: string, suffix: string): boolean {
  for (const line of body.split('\n')) {
    const [hashSuffix, count] = line.trim().split(':')
    if (hashSuffix === suffix && Number(count) > 0) return true
  }
  return false
}

/**
 * Checks a password against Have I Been Pwned with k-anonymity: only the first five
 * characters of its SHA-1 hash leave the server, and padding hides the answer size.
 * @returns true when leaked, false when not, `null` when the check could not run
 */
export async function isPasswordLeaked(
  password: string,
  options: LeakCheckOptions = {},
): Promise<boolean | null> {
  const hash = await sha1Hex(password)
  const fetcher = options.fetch ?? globalThis.fetch
  try {
    const response = await fetcher(`${RANGE_URL}${hash.slice(0, 5)}`, {
      headers: { 'add-padding': 'true' },
      signal: AbortSignal.timeout(options.timeoutMs ?? 3000),
    })
    if (!response.ok) return null
    return foundIn(await response.text(), hash.slice(5))
  } catch {
    return null
  }
}
