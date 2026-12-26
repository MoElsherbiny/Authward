import { readEnv } from './env'
import { fail } from './fail'
import { readOriginPattern } from './origin-pattern'
import type { AuthOptions } from './types'
import type { ResolvedUrls } from './url-types'

/** Reads an http or https URL and returns its origin, or fails naming `option`. */
export function resolveOrigin(option: string, value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    fail(option, `"${value}" is not a valid URL.`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    fail(option, 'use an http or https URL.')
  return url.origin
}

/** Checks a list of origins and origin patterns, or fails naming the bad one. */
export function resolveOriginList(option: string, origins: readonly string[]): string[] {
  if (!Array.isArray(origins)) fail(option, 'pass an array of origins.')
  return origins.map((value: string, index) => {
    const read = readOriginPattern(value)
    return 'origin' in read
      ? read.origin
      : fail(`${option}[${index}]`, `"${value}" ${read.problem}`)
  })
}

/**
 * Checks `baseURL` and `trustedOrigins`, fixed or worked out per request.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function resolveUrls(
  options: Pick<AuthOptions, 'baseURL' | 'trustedOrigins'>,
): ResolvedUrls {
  const given = options.baseURL ?? readEnv('AUTH_URL')
  const origins = options.trustedOrigins ?? []
  const trusted =
    typeof origins === 'function'
      ? { trustedOrigins: [], trustedOriginsFor: origins }
      : {
          trustedOrigins: resolveOriginList('trustedOrigins', origins),
          trustedOriginsFor: undefined,
        }
  if (given === undefined || typeof given === 'function')
    return { baseURL: undefined, baseURLFor: given, ...trusted }
  if (typeof given === 'string')
    return { baseURL: resolveOrigin('baseURL', given), baseURLFor: undefined, ...trusted }
  if (typeof given !== 'object' || given === null || typeof given.fallback !== 'string')
    fail('baseURL', 'pass a URL, { allowed, fallback } or a function.')
  const fallback = resolveOrigin('baseURL.fallback', given.fallback)
  const allowed = resolveOriginList('baseURL.allowed', given.allowed)
  return { baseURL: fallback, baseURLFor: { allowed, fallback }, ...trusted }
}
