const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const ZONE = /^%[0-9a-z._-]+$/i
const HEX_GROUP = /^[0-9a-f]{1,4}$/i
const MAPPED_IPV4 = /^::ffff:(.+)$/i

function isIpv6(value: string): boolean {
  const percent = value.indexOf('%')
  const address = percent === -1 ? value : value.slice(0, percent)
  if (percent !== -1 && !ZONE.test(value.slice(percent))) return false
  const mapped = MAPPED_IPV4.exec(address)
  if (mapped?.[1]) return IPV4.test(mapped[1])
  if (address.includes(':::')) return false
  const halves = address.split('::')
  if (halves.length > 2) return false
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves[1] ? halves[1].split(':') : []
  if (head.some((group) => !HEX_GROUP.test(group)) || tail.some((group) => !HEX_GROUP.test(group)))
    return false
  const count = head.length + tail.length
  return halves.length === 1 ? count === 8 : count < 8
}

/** True when the text is an IPv4 or IPv6 address (including IPv4-mapped IPv6). */
export function isIpAddress(value: string): boolean {
  return IPV4.test(value) || (value.includes(':') && isIpv6(value))
}
