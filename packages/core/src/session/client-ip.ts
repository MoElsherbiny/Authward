import type { EndpointContext } from '../http/endpoint'
import { connectionAddress } from './connection-address'
import { isIpAddress } from './ip-address'
import { inRanges, parseRange } from './ip-range'

const MAX_USER_AGENT = 512
const PORT = /:\d{1,5}$/

/**
 * The client IP header of common hosts, for `advanced.ipAddressHeaders`. Each host sets its
 * header itself, so clients can't fake it. Use one only when every request comes through that
 * host: a server that also answers directly would believe a forged header.
 */
export const CLIENT_IP_HEADERS: {
  readonly cloudflare: readonly string[]
  readonly cloudfront: readonly string[]
  readonly fly: readonly string[]
  readonly netlify: readonly string[]
  readonly vercel: readonly string[]
} = {
  cloudflare: ['cf-connecting-ip'],
  cloudfront: ['cloudfront-viewer-address'],
  fly: ['fly-client-ip'],
  netlify: ['x-nf-client-connection-ip'],
  vercel: ['x-vercel-forwarded-for'],
}

/** Reads `1.2.3.4`, `1.2.3.4:5678`, `[2001:db8::1]:5678` or a full IPv6 address with a port. */
function readAddress(entry: string): string | null {
  const text = entry.trim()
  if (isIpAddress(text)) return text
  const bare = text.replace(PORT, '')
  const address = bare.startsWith('[') && bare.endsWith(']') ? bare.slice(1, -1) : bare
  return isIpAddress(address) ? address : null
}

/** The address none of our own proxies added, or `null` when the list is not as expected. */
function pickClient(list: readonly string[], proxies: number | readonly string[]): string | null {
  if (typeof proxies === 'number') return readAddress(list.at(-proxies) ?? '')
  const ranges = proxies.flatMap((range) => parseRange(range) ?? [])
  for (const entry of list.toReversed()) {
    const address = readAddress(entry)
    if (!address || !inRanges(address, ranges)) return address
  }
  return null
}

/**
 * Reads the client IP from headers a trusted proxy sets. A list such as `x-forwarded-for`
 * grows by one entry per proxy, so only the entries your own proxies added can be believed.
 * @param proxies how many proxies you run, or their addresses and ranges
 * @returns the IP, or `null` when no trusted header holds a valid address
 */
export function getClientIp(
  headers: Headers,
  trusted: readonly string[],
  proxies: number | readonly string[] = 1,
): string | null {
  for (const name of trusted) {
    const value = headers.get(name)
    const address = value ? pickClient(value.split(','), proxies) : null
    if (address) return address
  }
  return null
}

/**
 * The client IP of a call: from `advanced.ipAddressHeaders`, or else the address that
 * connected to the server, when the framework adapter passed it on and it is not private.
 */
export function clientIpOf(
  ctx: Pick<EndpointContext, 'context'> & Partial<Pick<EndpointContext, 'headers' | 'request'>>,
): string | null {
  const headers = ctx.headers ?? ctx.request?.headers
  if (!headers) return null
  const { ipAddressHeaders, trustedProxies } = ctx.context.resolved
  return getClientIp(headers, ipAddressHeaders, trustedProxies) ?? connectionAddress(ctx.request)
}

/** Reads the user agent, cut to a safe length for storage. */
export function getUserAgent(headers: Headers): string | null {
  return headers.get('user-agent')?.slice(0, MAX_USER_AGENT) ?? null
}
