import { utf8ToBytes } from './encoding'
import { findNativeScrypt, nativeScrypt } from './native-scrypt'

/** Cost settings for scrypt (RFC 7914). */
export interface ScryptParams {
  /** CPU and memory cost N. A power of two above 1. */
  readonly N: number
  /** Block size r. */
  readonly r: number
  /** Parallelism p. */
  readonly p: number
  /** Length of the derived key in bytes. */
  readonly dkLen: number
}

/** The most memory one hash may use, in bytes. */
export const MAX_SCRYPT_MEMORY: number = 256 * 1024 * 1024

/** The memory a set of cost settings needs, in bytes. */
export function scryptMemory(N: number, r: number, p: number): number {
  return 128 * r * N + 128 * r * p
}

/** PBKDF2-HMAC-SHA-256 with one round, from Web Crypto. */
async function pbkdf2(
  password: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  bytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', password, 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1 },
    key,
    bytes * 8,
  )
  return new Uint8Array(bits)
}

const rotl = (value: number, shift: number): number => (value << shift) | (value >>> (32 - shift))

/** The 32 quarter steps of one Salsa20 double round: target, two inputs, rotation. */
const STEPS = new Uint8Array([
  4, 0, 12, 7, 8, 4, 0, 9, 12, 8, 4, 13, 0, 12, 8, 18, 9, 5, 1, 7, 13, 9, 5, 9, 1, 13, 9, 13, 5, 1,
  13, 18, 14, 10, 6, 7, 2, 14, 10, 9, 6, 2, 14, 13, 10, 6, 2, 18, 3, 15, 11, 7, 7, 3, 15, 9, 11, 7,
  3, 13, 15, 11, 7, 18, 1, 0, 3, 7, 2, 1, 0, 9, 3, 2, 1, 13, 0, 3, 2, 18, 6, 5, 4, 7, 7, 6, 5, 9, 4,
  7, 6, 13, 5, 4, 7, 18, 11, 10, 9, 7, 8, 11, 10, 9, 9, 8, 11, 13, 10, 9, 8, 18, 12, 15, 14, 7, 13,
  12, 15, 9, 14, 13, 12, 13, 15, 14, 13, 18,
])

/** Salsa20/8 core on 16 words, written back into `b` at `offset`. */
function salsa8(b: Uint32Array, offset: number, x: Uint32Array): void {
  for (let i = 0; i < 16; i++) x[i] = b[offset + i] as number
  for (let round = 0; round < 4; round++) {
    for (let s = 0; s < 128; s += 4) {
      const sum =
        ((x[STEPS[s + 1] as number] as number) + (x[STEPS[s + 2] as number] as number)) | 0
      const t = STEPS[s] as number
      x[t] = (x[t] as number) ^ rotl(sum, STEPS[s + 3] as number)
    }
  }
  for (let i = 0; i < 16; i++) b[offset + i] = ((b[offset + i] as number) + (x[i] as number)) | 0
}

/** BlockMix with Salsa20/8: reads `input`, writes the shuffled result to `output`. */
function blockMix(input: Uint32Array, output: Uint32Array, r: number, t: Uint32Array): void {
  const words = 32 * r
  const x = new Uint32Array(16)
  t.set(input.subarray(words - 16, words), 0)
  for (let i = 0; i < 2 * r; i++) {
    for (let j = 0; j < 16; j++) t[j] = (t[j] as number) ^ (input[i * 16 + j] as number)
    salsa8(t, 0, x)
    const target = (i % 2 === 0 ? i / 2 : r + (i - 1) / 2) * 16
    output.set(t.subarray(0, 16), target)
  }
}

/** ROMix: the memory-hard core of scrypt, run on one block in place. */
function roMix(block: Uint32Array, N: number, r: number): void {
  const words = 32 * r
  const v = new Uint32Array(words * N)
  const x = new Uint32Array(words)
  const y = new Uint32Array(words)
  const t = new Uint32Array(16)
  x.set(block)
  for (let i = 0; i < N; i++) {
    v.set(x, i * words)
    blockMix(x, y, r, t)
    x.set(y)
  }
  for (let i = 0; i < N; i++) {
    const j = ((x[words - 16] as number) >>> 0) & (N - 1)
    for (let k = 0; k < words; k++) x[k] = (x[k] as number) ^ (v[j * words + k] as number)
    blockMix(x, y, r, t)
    x.set(y)
  }
  block.set(x)
}

function checkParams({ N, r, p, dkLen }: ScryptParams): void {
  if (!Number.isInteger(N) || N < 2 || (N & (N - 1)) !== 0)
    throw new RangeError('scrypt N must be a power of two above 1.')
  if (!Number.isInteger(r) || r < 1 || !Number.isInteger(p) || p < 1)
    throw new RangeError('scrypt r and p must be whole numbers of 1 or more.')
  if (!Number.isInteger(dkLen) || dkLen < 16)
    throw new RangeError('scrypt dkLen must be 16 or more.')
  if (scryptMemory(N, r, p) > MAX_SCRYPT_MEMORY)
    throw new RangeError('scrypt would use over 256 MB.')
}

const toWords = (bytes: Uint8Array): Uint32Array => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const words = new Uint32Array(bytes.length / 4)
  for (let i = 0; i < words.length; i++) words[i] = view.getUint32(i * 4, true)
  return words
}

const toBytes = (words: Uint32Array): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(words.length * 4)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < words.length; i++) view.setUint32(i * 4, words[i] as number, true)
  return bytes
}

/**
 * Derives a key with scrypt (RFC 7914), in plain JavaScript on Web Crypto's PBKDF2. Works on
 * every runtime, but runs on the main thread, so prefer `scrypt`, which uses native code when
 * it can.
 */
export async function scryptPortable(
  password: string | Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  params: ScryptParams,
): Promise<Uint8Array<ArrayBuffer>> {
  checkParams(params)
  const { N, r, p, dkLen } = params
  const secret = typeof password === 'string' ? utf8ToBytes(password) : password
  const words = toWords(await pbkdf2(secret, salt, p * 128 * r))
  for (let i = 0; i < p; i++) roMix(words.subarray(i * 32 * r, (i + 1) * 32 * r), N, r)
  return pbkdf2(secret, toBytes(words), dkLen)
}

/**
 * Derives a key with scrypt (RFC 7914). Uses the runtime's native scrypt where it exists
 * (Node.js, Bun, Deno, Workers with Node.js compatibility), which is several times faster and
 * keeps the event loop free, and the portable version everywhere else. Both give the same bytes.
 */
export async function scrypt(
  password: string | Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  params: ScryptParams,
): Promise<Uint8Array<ArrayBuffer>> {
  checkParams(params)
  const native = findNativeScrypt()
  if (!native) return scryptPortable(password, salt, params)
  const secret = typeof password === 'string' ? utf8ToBytes(password) : password
  try {
    return await nativeScrypt(native, secret, salt, params, MAX_SCRYPT_MEMORY + 1024 * 1024)
  } catch {
    return scryptPortable(password, salt, params)
  }
}
