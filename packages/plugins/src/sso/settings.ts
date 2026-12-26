import { AuthwardError, type FetchFn, readTextLimited } from '@authward/core'
import type { ResolveHost } from '../shared/public-address'
import type { SsoOptions } from './types'

/** {@link SsoOptions} with defaults filled in. */
export interface ResolvedSso {
  readonly defaultRole: string
  readonly assignableRoles: ReadonlySet<string>
  readonly disableSignUp: boolean
  readonly maximumConnections: number
  readonly maximumDomains: number
  /** `null` follows the organization plugin's limit. */
  readonly membershipLimit: number | null
  readonly domainGraceMs: number
  readonly resolveTxt: ((name: string) => Promise<readonly string[]>) | undefined
  readonly resolveHost: ResolveHost | null | undefined
}

function fail(message: string): never {
  throw new AuthwardError('INVALID_OPTIONS', { message: `sso: ${message}` })
}

function limit(value: number | undefined, fallback: number, max: number, name: string): number {
  const chosen = value ?? fallback
  if (!Number.isInteger(chosen) || chosen < 1 || chosen > max)
    fail(`${name} must be a whole number from 1 to ${max}.`)
  return chosen
}

/** Checks the options and fills in defaults. */
export function resolveSso(options: SsoOptions = {}): ResolvedSso {
  const assignable = new Set(options.assignableRoles ?? ['member', 'admin'])
  const defaultRole = options.defaultRole ?? 'member'
  if (!assignable.has(defaultRole)) fail('defaultRole must be one of assignableRoles.')
  return {
    defaultRole,
    assignableRoles: assignable,
    disableSignUp: options.disableSignUp === true,
    maximumConnections: limit(options.maximumConnections, 5, 50, 'maximumConnections'),
    maximumDomains: limit(options.maximumDomains, 20, 200, 'maximumDomains'),
    membershipLimit:
      options.membershipLimit === undefined
        ? null
        : limit(options.membershipLimit, 100, 100_000, 'membershipLimit'),
    domainGraceMs: limit(options.domainGracePeriod, 7, 90, 'domainGracePeriod') * 86_400_000,
    resolveTxt: options.resolveTxt,
    resolveHost: options.resolveHost,
  }
}

/** Joins the quoted parts of a TXT answer: `"a" "b"` is `ab`. */
function txtValue(data: string): string {
  const parts = data.match(/"((?:[^"\\]|\\.)*)"/g)
  if (!parts) return data
  return parts.map((part) => part.slice(1, -1).replace(/\\(.)/g, '$1')).join('')
}

const DNS_TIMEOUT_MS = 10_000
const MAX_DNS_BYTES = 256 * 1024

/** TXT records over DNS over HTTPS (RFC 8484 JSON). No answer and NXDOMAIN are both empty. */
export async function dohTxt(fetch: FetchFn, name: string): Promise<string[]> {
  const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`
  const response = await fetch(url, {
    headers: { accept: 'application/dns-json' },
    signal: AbortSignal.timeout(DNS_TIMEOUT_MS),
  })
  if (!response.ok) throw new AuthwardError('INTERNAL_ERROR', { message: 'DNS lookup failed.' })
  const text = await readTextLimited(response, MAX_DNS_BYTES)
  if (text === null) throw new AuthwardError('INTERNAL_ERROR', { message: 'DNS lookup failed.' })
  const body = JSON.parse(text) as { Answer?: { type?: number; data?: unknown }[] }
  return (body.Answer ?? [])
    .filter((answer) => answer.type === 16 && typeof answer.data === 'string')
    .map((answer) => txtValue(answer.data as string))
}
