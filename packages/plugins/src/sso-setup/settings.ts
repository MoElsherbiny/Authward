import { AuthwardError } from '@authward/core'
import type { SsoSetupOptions } from './types'

const HOUR = 3600
const DAY = 24 * HOUR

/** {@link SsoSetupOptions} with defaults filled in. */
export interface ResolvedSsoSetup {
  /** `null` means owners and `admin`. */
  readonly adminRoles: ReadonlySet<string> | null
  /** `null` means owners. */
  readonly approverRoles: ReadonlySet<string> | null
  readonly linkLifetime: number
  readonly portalURL: string | null
  readonly issuerHosts: readonly string[] | null
}

function fail(message: string): never {
  throw new AuthwardError('INVALID_OPTIONS', { message: `ssoSetup: ${message}` })
}

const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

function portalOf(value: string | undefined): string | null {
  if (value === undefined) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return fail('portalURL must be a full URL.')
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    fail('portalURL must use https.')
  if (url.hash || url.search) fail('portalURL must not have a query or a # part.')
  return url.toString()
}

function hostsOf(value: readonly string[] | undefined): readonly string[] | null {
  if (value === undefined) return null
  if (value.length === 0 || value.length > 50) fail('issuerHosts needs 1 to 50 hosts.')
  const hosts = value.map((host) => host.trim().toLowerCase())
  if (hosts.some((host) => !HOST.test(host))) fail('issuerHosts must be host names, like okta.com.')
  return hosts
}

function rolesOf(name: string, roles: readonly string[]): ReadonlySet<string> {
  if (roles.length === 0 || roles.some((role) => !role.trim())) fail(`${name} needs a role.`)
  return new Set(roles)
}

/** Checks the options and fills in defaults. */
export function resolveSsoSetup(options: SsoSetupOptions = {}): ResolvedSsoSetup {
  const lifetime = options.linkLifetime ?? 3 * DAY
  if (!Number.isInteger(lifetime) || lifetime < HOUR || lifetime > 14 * DAY)
    fail('linkLifetime must be whole seconds from 1 hour to 14 days.')
  return {
    adminRoles: options.adminRoles ? rolesOf('adminRoles', options.adminRoles) : null,
    approverRoles: options.approverRoles ? rolesOf('approverRoles', options.approverRoles) : null,
    linkLifetime: lifetime,
    portalURL: portalOf(options.portalURL),
    issuerHosts: hostsOf(options.issuerHosts),
  }
}
