import { isIpAddress } from './ip-address'

const MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i
const BITS = 128

/** An address as one 128-bit number. IPv4 sits in the `::ffff:0:0/96` block, as sockets show it. */
function toNumber(address: string): bigint | null {
  const bare = address.split('%')[0] ?? ''
  if (!isIpAddress(bare)) return null
  const v4 = MAPPED.exec(bare)?.[1] ?? (bare.includes(':') ? null : bare)
  if (v4)
    return v4.split('.').reduce((sum, part) => sum * 256n + BigInt(part), 0n) + (0xffffn << 32n)
  const [head = '', tail] = bare.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const zeros = Array<string>(tail === undefined ? 0 : 8 - left.length - right.length).fill('0')
  return [...left, ...zeros, ...right].reduce((sum, g) => sum * 65536n + BigInt(`0x${g}`), 0n)
}

/** An address block, such as `10.0.0.0/8`. */
export interface IpRange {
  readonly base: bigint
  readonly shift: bigint
}

/** Reads an address or a CIDR range. @returns `null` when it is neither */
export function parseRange(text: string): IpRange | null {
  const [address = '', length, extra] = text.split('/')
  const base = toNumber(address)
  if (base === null || extra !== undefined) return null
  const width = address.includes(':') ? BITS : 32
  if (length !== undefined && !/^\d{1,3}$/.test(length)) return null
  const prefix = length === undefined ? width : Number(length)
  if (prefix > width) return null
  const shift = BigInt(width - prefix)
  return { base: base >> shift, shift }
}

/** Whether an address is inside one of these ranges. */
export function inRanges(address: string, ranges: readonly IpRange[]): boolean {
  const value = toNumber(address)
  return value !== null && ranges.some((range) => value >> range.shift === range.base)
}

const PRIVATE = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10',
  '169.254.0.0/16',
  '::1',
  'fc00::/7',
  'fe80::/10',
].flatMap((text) => parseRange(text) ?? [])

/** Whether an address is private, so a proxy on the same network may be what connected. */
export function isPrivateAddress(address: string): boolean {
  return inRanges(address, PRIVATE)
}
