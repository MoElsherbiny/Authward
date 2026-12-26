import { parseRange } from '../session/ip-range'
import { isSecondaryStorage } from '../storage/secondary-storage'
import { fail } from './fail'
import type {
  ResolvedCookieOptions,
  ResolvedSessionOptions,
  ResolvedSessionSettings,
} from './session-types'
import type { AuthOptions } from './types'

const DAY = 60 * 60 * 24
const MAX_EXPIRES_IN = 400 * DAY // browsers cap cookie lifetimes at 400 days
const DEFAULT_CACHE_AGE = 5 * 60
const DEFAULT_FRESH_AGE = 10 * 60
const SAME_SITE = { lax: 'Lax', strict: 'Strict', none: 'None' } as const
const MAX_CACHE_AGE = DAY
const PREFIX_PATTERN = /^[A-Za-z0-9_-]{1,32}$/
const HEADER_PATTERN = /^[a-z0-9-]{1,64}$/
const DOMAIN_PATTERN = /^\.?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i

function seconds(option: string, value: number | undefined, fallback: number, max: number) {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value < 0 || value > max)
    fail(option, `use a whole number of seconds from 0 to ${max}.`)
  return value
}

function resolveSession(options: AuthOptions, hasStorage: boolean): ResolvedSessionOptions {
  const session = options.session ?? {}
  const expiresIn = seconds('session.expiresIn', session.expiresIn, 7 * DAY, MAX_EXPIRES_IN)
  if (expiresIn === 0) fail('session.expiresIn', 'a session must last at least 1 second.')
  const updateAge = seconds('session.updateAge', session.updateAge, DAY, MAX_EXPIRES_IN)
  if (updateAge > expiresIn) fail('session.updateAge', 'it must not be longer than expiresIn.')
  const maxLifetime = seconds(
    'session.maxLifetime',
    session.maxLifetime,
    Math.max(30 * DAY, expiresIn),
    MAX_EXPIRES_IN,
  )
  if (maxLifetime < expiresIn) fail('session.maxLifetime', 'it must not be shorter than expiresIn.')
  const maxAge = seconds(
    'session.cookieCache.maxAge',
    session.cookieCache?.maxAge,
    DEFAULT_CACHE_AGE,
    MAX_CACHE_AGE,
  )
  for (const name of ['initialFields', 'extend'] as const)
    if (session[name] !== undefined && typeof session[name] !== 'function')
      fail(`session.${name}`, 'pass a function.')
  if (session.storeSessionInDatabase && !hasStorage)
    fail('session.storeSessionInDatabase', 'it only applies when secondaryStorage is set.')
  return {
    expiresIn,
    updateAge,
    freshAge: seconds('session.freshAge', session.freshAge, DEFAULT_FRESH_AGE, MAX_EXPIRES_IN),
    maxLifetime,
    disableRefresh: session.disableSessionRefresh === true,
    cookieCache: { enabled: session.cookieCache?.enabled === true, maxAge },
    storeInDatabase: !hasStorage || session.storeSessionInDatabase === true,
    bearer: session.bearer === true,
  }
}

function resolveCrossSite(options: AuthOptions) {
  const { sameSite = 'lax', partitioned = false } = options.advanced?.cookies ?? {}
  if (!Object.hasOwn(SAME_SITE, sameSite))
    fail('advanced.cookies.sameSite', 'use "lax", "strict" or "none".')
  if (options.advanced?.useSecureCookies === false && (sameSite === 'none' || partitioned))
    fail('advanced.cookies', 'sameSite "none" and partitioned need secure cookies.')
  return { sameSite: SAME_SITE[sameSite], partitioned }
}

function resolveCookies(options: AuthOptions, baseURL: string | undefined): ResolvedCookieOptions {
  const advanced = options.advanced ?? {}
  const prefix = advanced.cookiePrefix ?? 'authward'
  if (!PREFIX_PATTERN.test(prefix))
    fail('advanced.cookiePrefix', 'use 1 to 32 letters, digits, "-" or "_".')
  const cross = advanced.crossSubDomainCookies
  let domain: string | undefined
  if (cross?.enabled) {
    const fromBase = baseURL ? new URL(baseURL).hostname : undefined
    domain = cross.domain ?? fromBase
    if (!domain)
      fail(
        'advanced.crossSubDomainCookies.domain',
        'set it, such as "example.com", or set baseURL or AUTH_URL.',
      )
    if (!DOMAIN_PATTERN.test(domain))
      fail('advanced.crossSubDomainCookies.domain', `"${domain}" is not a domain name.`)
  }
  return { prefix, secure: advanced.useSecureCookies, domain, ...resolveCrossSite(options) }
}

function resolveIpHeaders(headers: readonly string[] | undefined): string[] {
  return (headers ?? []).map((header, index) => {
    const name = header.toLowerCase()
    if (!HEADER_PATTERN.test(name))
      fail(`advanced.ipAddressHeaders[${index}]`, `"${header}" is not a header name.`)
    return name
  })
}

function resolveProxies(proxies: number | readonly string[] | undefined) {
  if (proxies === undefined) return 1
  if (typeof proxies === 'number') {
    if (!Number.isInteger(proxies) || proxies < 1 || proxies > 20)
      fail('advanced.trustedProxies', 'use a whole number from 1 to 20, or a list of ranges.')
    return proxies
  }
  for (const [index, range] of proxies.entries())
    if (!parseRange(range))
      fail(`advanced.trustedProxies[${index}]`, `"${range}" is not an address or a range.`)
  return [...proxies]
}

/**
 * Validates session, cookie, request and secondary storage options.
 * @param baseURL the resolved base URL, which may come from `AUTH_URL`
 * @throws AuthwardError INVALID_OPTIONS
 */
export function resolveSessionSettings(
  options: AuthOptions,
  baseURL?: string,
): ResolvedSessionSettings {
  const storage = options.secondaryStorage
  if (storage !== undefined && !isSecondaryStorage(storage))
    fail('secondaryStorage', 'it needs get, set and delete methods.')
  return {
    session: resolveSession(options, storage !== undefined),
    cookies: resolveCookies(options, baseURL),
    ipAddressHeaders: resolveIpHeaders(options.advanced?.ipAddressHeaders),
    trustedProxies: resolveProxies(options.advanced?.trustedProxies),
    disableCSRFCheck: options.advanced?.disableCSRFCheck === true,
    secondaryStorage: storage,
  }
}
