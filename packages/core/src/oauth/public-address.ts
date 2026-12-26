import { AuthwardError } from '../domain/errors'
import type { FetchFn } from './http'

/** Looks up the IP addresses of a host name, IPv4 and IPv6 together. */
export type ResolveHost = (host: string) => Promise<readonly string[]>

const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
// [first octet, second octet low, second octet high], with -1 meaning any second octet.
const PRIVATE_V4: readonly (readonly [number, number, number])[] = [
  [0, -1, -1],
  [10, -1, -1],
  [100, 64, 127],
  [127, -1, -1],
  [169, 254, 254],
  [172, 16, 31],
  [192, 168, 168],
  [198, 18, 19],
]

function privateV4(ip: string): boolean {
  const parts = V4.exec(ip)?.slice(1).map(Number)
  if (!parts || parts.some((part) => part > 255)) return true
  const [a = 0, b = 0, c = 0] = parts
  if (a >= 224 || (a === 192 && b === 0 && (c === 0 || c === 2))) return true
  if ((a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return true
  return PRIVATE_V4.some(
    ([first, low, high]) => a === first && (low < 0 || (b >= low && b <= high)),
  )
}

/** The 8 groups of an IPv6 address, or null when it isn't one. */
function groupsOf(ip: string): number[] | null {
  let text = ip.toLowerCase()
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text)?.[1]
  if (v4) {
    const [a = 0, b = 0, c = 0, d = 0] = v4.split('.').map(Number)
    text = text.replace(v4, `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`)
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves[1] ? halves[1].split(':') : []
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0
  const all = [...head, ...Array<string>(Math.max(fill, 0)).fill('0'), ...tail]
  if (all.length !== 8 || all.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null
  return all.map((group) => Number.parseInt(group, 16))
}

function embeddedV4(groups: number[]): string {
  const [high = 0, low = 0] = groups.slice(6)
  return [high >> 8, high & 255, low >> 8, low & 255].join('.')
}

function isSpecialUseV6(groups: readonly number[]): boolean {
  const [first = 0, second = 0, third = 0, fourth = 0, fifth = 0, sixth = 0] = groups
  // ::ffff:0:0:0/96 (IPv4-translated, RFC 2765)
  if (first === 0 && second === 0 && third === 0 && fourth === 0 && fifth === 0xffff && sixth === 0)
    return true
  // 100::/64 (Discard-Only, RFC 6666)
  if (first === 0x0100 && second === 0 && third === 0 && fourth === 0) return true
  // 2001::/23 (IETF protocol assignments: Teredo, benchmarking, ORCHID, AMT)
  if (first === 0x2001 && (second & 0xfe00) === 0) return true
  // 2001:db8::/32 (Documentation) and 2002::/16 (6to4, RFC 7526)
  if ((first === 0x2001 && second === 0x0db8) || first === 0x2002) return true
  return (
    (first & 0xfe00) === 0xfc00 ||
    (first & 0xffc0) === 0xfe80 ||
    (first & 0xffc0) === 0xfec0 ||
    (first & 0xff00) === 0xff00
  )
}

function privateV6(ip: string): boolean {
  const groups = groupsOf(ip)
  if (!groups) return true
  const [first = 0, second = 0, third = 0] = groups
  const zeroHead = groups.slice(0, 5).every((group) => group === 0)
  if (zeroHead && (groups[5] === 0 || groups[5] === 0xffff)) {
    // ::, ::1, IPv4-compatible and IPv4-mapped addresses.
    return groups[5] === 0 && groups[6] === 0 ? true : privateV4(embeddedV4(groups))
  }
  // 64:ff9b:1::/48 (RFC 8215 Local-Use Translation) is always private.
  if (first === 0x64 && second === 0xff9b && third === 1) return true
  // 64:ff9b::/96 (NAT64 Well-Known Prefix, RFC 6052)
  if (
    first === 0x64 &&
    second === 0xff9b &&
    third === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0
  )
    return privateV4(embeddedV4(groups))
  return isSpecialUseV6(groups)
}

/**
 * Whether an IP address is private, local, reserved or not an address at all: loopback,
 * private ranges, link-local (cloud metadata at 169.254.169.254), carrier-grade NAT,
 * multicast, documentation ranges, and IPv4 inside IPv6.
 */
export function isPrivateAddress(ip: string): boolean {
  return ip.includes(':') ? privateV6(ip) : privateV4(ip)
}

const DOH_TIMEOUT_MS = 5000

/** A and AAAA records over DNS over HTTPS (RFC 8484 JSON) at `cloudflare-dns.com`. */
export function dohAddresses(fetch: FetchFn): ResolveHost {
  const lookup = async (host: string, type: 'A' | 'AAAA'): Promise<string[]> => {
    const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`
    const response = await fetch(url, {
      headers: { accept: 'application/dns-json' },
      redirect: 'error',
      signal: AbortSignal.timeout(DOH_TIMEOUT_MS),
    })
    if (!response.ok) throw new AuthwardError('INTERNAL_ERROR', { message: 'DNS lookup failed.' })
    const body = (await response.json()) as { Answer?: { type?: number; data?: unknown }[] }
    const wanted = type === 'A' ? 1 : 28
    return (body.Answer ?? [])
      .filter((answer) => answer.type === wanted && typeof answer.data === 'string')
      .map((answer) => answer.data as string)
  }
  return async (host) => [...(await lookup(host, 'A')), ...(await lookup(host, 'AAAA'))]
}

interface BuiltinHost {
  readonly process?: { readonly getBuiltinModule?: (id: string) => unknown }
}

type NodeDnsLookup = (
  hostname: string,
  options: { readonly all: true },
) => Promise<readonly { readonly address: string }[]>

function findNativeLookup(): NodeDnsLookup | undefined {
  try {
    const host = globalThis as BuiltinHost
    const mod = host.process?.getBuiltinModule?.('node:dns/promises') as
      | { lookup?: unknown }
      | undefined
    return typeof mod?.lookup === 'function' ? (mod.lookup as NodeDnsLookup) : undefined
  } catch {
    return undefined
  }
}

/**
 * Default host resolver: uses Node's native `dns.promises.lookup(host, { all: true })`
 * via `process.getBuiltinModule` so OS-level `/etc/hosts` and split-horizon DNS are checked,
 * falling back to DNS over HTTPS on non-Node edge runtimes.
 */
export function defaultResolveHost(fetch: FetchFn): ResolveHost {
  const lookup = findNativeLookup()
  if (!lookup) return dohAddresses(fetch)
  return async (host) => (await lookup(host, { all: true })).map((entry) => entry.address)
}

/** Where a URL's host name points: only public addresses, any private one, or unknown. */
export type HostCheck = 'public' | 'private' | 'failed'

/**
 * Looks up a URL's host name and says whether every address it has is public. A name with no
 * address counts as private; a lookup that throws is `failed`, so the caller can try again.
 * `null` turns the lookup off, for servers whose outbound requests go through an egress
 * proxy that blocks private networks itself. A name whose records change between this lookup
 * and the request (DNS rebinding) can still slip through, which only such a proxy stops.
 */
export async function checkHost(url: string, resolve: ResolveHost | null): Promise<HostCheck> {
  if (resolve === null) return 'public'
  let addresses: readonly string[]
  try {
    addresses = await resolve(new URL(url).hostname)
  } catch {
    return 'failed'
  }
  return addresses.length > 0 && !addresses.some(isPrivateAddress) ? 'public' : 'private'
}
