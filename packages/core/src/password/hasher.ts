import { timingSafeEqual } from '../crypto/constant-time'
import { base64UrlToBytes, bytesToBase64Url } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'
import { MAX_SCRYPT_MEMORY, scrypt, scryptMemory } from '../crypto/scrypt'

/** Hashes and checks passwords. Pass your own to use Argon2id or bcrypt. */
export interface PasswordHasher {
  hash(password: string): Promise<string>
  verify(input: { readonly hash: string; readonly password: string }): Promise<boolean>
  /** True when a stored hash uses weaker settings than today's, so it should be redone. */
  needsRehash?(hash: string): boolean
}

/**
 * scrypt cost settings. Defaults: `logN` 14, `r` 8, `p` 5, the OWASP minimum that uses 16 MiB,
 * so it fits Cloudflare Workers' memory limit.
 */
export interface ScryptHasherOptions {
  /**
   * log2 of the cost N, from 10 to 20. Each step up doubles the memory, which may not pass
   * 256 MiB: with the default `r` and `p`, 17 is the highest that fits.
   */
  readonly logN?: number
  /** The block size. Default 8. */
  readonly r?: number
  /** The parallelism. Default 5. */
  readonly p?: number
}

interface Parsed {
  readonly logN: number
  readonly r: number
  readonly p: number
  readonly salt: Uint8Array<ArrayBuffer>
  readonly key: Uint8Array<ArrayBuffer>
}

const SALT_BYTES = 16
const KEY_BYTES = 32
const PREFIX = '$scrypt$'
const FORMAT = /^\$scrypt\$ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})\$([\w-]+)\$([\w-]+)$/

function parse(hash: string): Parsed | null {
  const match = FORMAT.exec(hash)
  if (!match) return null
  const [, ln, r, p, salt, key] = match
  const saltBytes = base64UrlToBytes(salt ?? '')
  const keyBytes = base64UrlToBytes(key ?? '')
  if (!saltBytes || !keyBytes || keyBytes.length < 16) return null
  return { logN: Number(ln), r: Number(r), p: Number(p), salt: saltBytes, key: keyBytes }
}

function checkOptions(logN: number, r: number, p: number): void {
  if (!Number.isInteger(logN) || logN < 10 || logN > 20)
    throw new RangeError('scrypt logN must be a whole number from 10 to 20.')
  if (!Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 16)
    throw new RangeError('scrypt r must be 1 to 32 and p 1 to 16.')
  if (scryptMemory(2 ** logN, r, p) > MAX_SCRYPT_MEMORY)
    throw new RangeError('These scrypt settings need more than 256 MiB. Lower logN or r.')
}

const withinLimits = (parsed: Parsed): boolean =>
  parsed.logN >= 1 &&
  parsed.logN <= 20 &&
  parsed.r >= 1 &&
  parsed.r <= 32 &&
  parsed.p >= 1 &&
  parsed.p <= 16 &&
  scryptMemory(2 ** parsed.logN, parsed.r, parsed.p) <= MAX_SCRYPT_MEMORY

/**
 * The default password hasher: scrypt with a random 16-byte salt per password,
 * stored as a PHC string such as `$scrypt$ln=14,r=8,p=5$<salt>$<hash>`. The settings
 * live in the string, so raising them later keeps old hashes working, and `needsRehash` lets a
 * sign-in upgrade an old hash.
 * @example
 * createAuth({ emailAndPassword: { enabled: true, password: createScryptHasher({ logN: 15 }) } })
 */
export function createScryptHasher(options: ScryptHasherOptions = {}): PasswordHasher {
  const { logN = 14, r = 8, p = 5 } = options
  checkOptions(logN, r, p)
  return {
    async hash(password) {
      const salt = randomBytes(SALT_BYTES)
      const key = await scrypt(password.normalize('NFKC'), salt, {
        N: 2 ** logN,
        r,
        p,
        dkLen: KEY_BYTES,
      })
      const settings = `ln=${logN},r=${r},p=${p}`
      return `${PREFIX}${settings}$${bytesToBase64Url(salt)}$${bytesToBase64Url(key)}`
    },
    async verify({ hash, password }) {
      const parsed = parse(hash)
      if (!parsed || !withinLimits(parsed)) return false
      const key = await scrypt(password.normalize('NFKC'), parsed.salt, {
        N: 2 ** parsed.logN,
        r: parsed.r,
        p: parsed.p,
        dkLen: parsed.key.length,
      })
      return timingSafeEqual(key, parsed.key)
    },
    needsRehash(hash) {
      const parsed = parse(hash)
      return !parsed || parsed.logN < logN || parsed.r < r || parsed.p < p
    },
  }
}
