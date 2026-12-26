import { AuthwardError } from '@authward/core'

/** Parses an IPv4 or IPv6 address into bytes, or null. IPv4-mapped IPv6 becomes IPv4. */
export function ipBytes(ip: string): number[] | null {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mapped?.[1]) return ipBytes(mapped[1])
  if (ip.includes('.')) {
    const parts = ip.split('.')
    if (parts.length !== 4) return null
    const bytes = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : -1))
    return bytes.every((byte) => byte >= 0 && byte <= 255) ? bytes : null
  }
  if (!/^[0-9a-f:]+$/i.test(ip) || ip.split('::').length > 2) return null
  const [head = '', tail] = ip.split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail === undefined || tail === '' ? [] : tail.split(':')
  const missing = 8 - left.length - right.length
  if (tail === undefined ? missing !== 0 : missing < 1) return null
  const groups = [...left, ...Array<string>(Math.max(missing, 0)).fill('0'), ...right]
  if (groups.some((group) => group.length === 0 || group.length > 4)) return null
  return groups.flatMap((group) => {
    const value = Number.parseInt(group, 16)
    return [value >> 8, value & 255]
  })
}

/** Whether a range is a valid address or `address/prefix`. */
export function isIpRange(range: string): boolean {
  const [address = '', prefix] = range.split('/')
  const bytes = ipBytes(address)
  if (!bytes) return false
  if (prefix === undefined) return true
  return /^\d{1,3}$/.test(prefix) && Number(prefix) <= bytes.length * 8
}

/** Whether `ip` is inside `range`, such as `10.0.0.0/8` or `2001:db8::/32`. */
export function ipInRange(ip: string, range: string): boolean {
  const [address = '', prefix] = range.split('/')
  const want = ipBytes(address)
  const have = ipBytes(ip)
  if (!want || !have || want.length !== have.length) return false
  let bits = prefix === undefined ? want.length * 8 : Number(prefix)
  for (let i = 0; i < want.length && bits > 0; i++, bits -= 8) {
    const mask = bits >= 8 ? 255 : (255 << (8 - bits)) & 255
    if (((want[i] ?? 0) & mask) !== ((have[i] ?? 0) & mask)) return false
  }
  return true
}

/** Refuses an allow-list entry that is not an IP address or CIDR range. */
export function checkRanges(ranges: readonly string[] | undefined): void {
  for (const range of ranges ?? [])
    if (!isIpRange(range))
      throw new AuthwardError('VALIDATION_ERROR', {
        message: `"${range.slice(0, 64)}" is not an IP address or CIDR range.`,
      })
}
