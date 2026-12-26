import { timingSafeEqual } from '@authward/core'
import { piWords } from './blowfish-pi'
import { createPacer, takeTurn } from './yielding'

const ALPHABET = './ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const FORMAT = /^\$2[aby]\$(\d{2})\$([./A-Za-z0-9]{22})([./A-Za-z0-9]{31})$/
/** "OrpheanBeholderScryDoubt" as six big-endian words. */
const MAGIC = [0x4f727068, 0x65616e42, 0x65686f6c, 0x64657253, 0x63727944, 0x6f756274]
/** The lowest valid bcrypt cost. */
export const MIN_BCRYPT_COST = 4
const MAX_VALID_COST = 31
/** The highest cost checked unless an option says otherwise. */
export const DEFAULT_MAX_COST = 14

let initial: Uint32Array | undefined

/** bcrypt's own base64: its alphabet, no padding. */
function decode(text: string, length: number): Uint8Array {
  const out = new Uint8Array(length)
  let bits = 0
  let value = 0
  let index = 0
  for (const char of text) {
    value = (value << 6) | ALPHABET.indexOf(char)
    bits += 6
    if (bits >= 8 && index < length) {
      bits -= 8
      out[index++] = (value >> bits) & 0xff
    }
  }
  return out
}

function encode(bytes: Uint8Array): string {
  let out = ''
  let bits = 0
  let value = 0
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff
    bits += 8
    while (bits >= 6) {
      bits -= 6
      out += ALPHABET[(value >> bits) & 63]
    }
  }
  return bits > 0 ? out + ALPHABET[(value << (6 - bits)) & 63] : out
}

/** Blowfish state: 18 P words, then four S-boxes of 256 words. */
class Blowfish {
  readonly state: Uint32Array = new Uint32Array(1042)
  private readonly lr: Uint32Array = new Uint32Array(2)

  constructor() {
    initial ??= piWords()
    this.state.set(initial)
  }

  private f(x: number): number {
    const s = this.state
    const a = s[18 + (x >>> 24)] ?? 0
    const b = s[274 + ((x >>> 16) & 0xff)] ?? 0
    const c = s[530 + ((x >>> 8) & 0xff)] ?? 0
    const d = s[786 + (x & 0xff)] ?? 0
    return (((a + b) ^ c) + d) >>> 0
  }

  /** Encrypts `lr` in place. */
  encrypt(lr: Uint32Array): void {
    const s = this.state
    let left = lr[0] ?? 0
    let right = lr[1] ?? 0
    for (let i = 0; i < 16; i += 2) {
      left ^= s[i] ?? 0
      right ^= this.f(left)
      right ^= s[i + 1] ?? 0
      left ^= this.f(right)
    }
    lr[0] = (right ^ (s[17] ?? 0)) >>> 0
    lr[1] = (left ^ (s[16] ?? 0)) >>> 0
  }

  /** Mixes `key` into P, then re-encrypts the whole state, folding in `salt` when given. */
  expand(key: Uint8Array, salt: Uint8Array | null): void {
    const s = this.state
    let offset = 0
    const word = (data: Uint8Array): number => {
      let value = 0
      for (let i = 0; i < 4; i++) {
        value = (value << 8) | (data[offset % data.length] ?? 0)
        offset++
      }
      return value >>> 0
    }
    for (let i = 0; i < 18; i++) s[i] = ((s[i] ?? 0) ^ word(key)) >>> 0
    offset = 0
    const lr = this.lr
    lr[0] = 0
    lr[1] = 0
    for (let i = 0; i < 1042; i += 2) {
      if (salt) {
        lr[0] = ((lr[0] ?? 0) ^ word(salt)) >>> 0
        lr[1] = ((lr[1] ?? 0) ^ word(salt)) >>> 0
      }
      this.encrypt(lr)
      s[i] = lr[0] ?? 0
      s[i + 1] = lr[1] ?? 0
    }
  }
}

async function derive(password: string, cost: number, salt: Uint8Array): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(password)
  // The key is the password and a closing zero byte, cut at 72 bytes.
  const key = new Uint8Array(Math.min(raw.length + 1, 72))
  key.set(raw.subarray(0, key.length))
  const cipher = new Blowfish()
  cipher.expand(key, salt)
  const breathe = createPacer()
  for (let round = 0; round < 2 ** cost; round++) {
    cipher.expand(key, null)
    cipher.expand(salt, null)
    const pause = breathe()
    if (pause) await pause
  }
  const text = Uint32Array.from(MAGIC)
  const pair = new Uint32Array(2)
  for (let block = 0; block < 6; block += 2) {
    pair[0] = text[block] ?? 0
    pair[1] = text[block + 1] ?? 0
    for (let i = 0; i < 64; i++) cipher.encrypt(pair)
    text[block] = pair[0] ?? 0
    text[block + 1] = pair[1] ?? 0
  }
  const out = new Uint8Array(24)
  const view = new DataView(out.buffer)
  for (let i = 0; i < text.length; i++) view.setUint32(i * 4, text[i] ?? 0)
  // bcrypt keeps 23 of the 24 bytes.
  return out.subarray(0, 23)
}

/** True for a bcrypt hash this module can check: `$2a$`, `$2b$` or `$2y$` with cost 4 to 31. */
export function isBcrypt(hash: string): boolean {
  return bcryptCost(hash) >= MIN_BCRYPT_COST
}

/** The cost a bcrypt hash was made with (4 to 31), or 0 for anything else. */
export function bcryptCost(hash: string): number {
  const match = FORMAT.exec(hash)
  if (!match) return 0
  const cost = Number(match[1])
  return cost >= MIN_BCRYPT_COST && cost <= MAX_VALID_COST ? cost : 0
}

/**
 * Checks a password against a bcrypt hash, as Supabase, Clerk, Auth0 and many apps store
 * them. Verify only: new passwords are hashed with your own hasher. It is plain JavaScript, so
 * it lets other requests run every few milliseconds and checks two passwords at a time. Costs
 * above `maxCost` (default 14) are refused so a planted hash can't tie up the server.
 */
export async function verifyBcrypt(
  hash: string,
  password: string,
  maxCost: number = DEFAULT_MAX_COST,
): Promise<boolean> {
  const match = FORMAT.exec(hash)
  if (!match) return false
  const [, costText = '', saltText = '', expected = ''] = match
  const cost = Number(costText)
  if (cost < 4 || cost > maxCost) return false
  const actual = encode(await takeTurn(() => derive(password, cost, decode(saltText, 16))))
  const encoder = new TextEncoder()
  return timingSafeEqual(encoder.encode(actual), encoder.encode(expected))
}
