import { parseUrl } from '../resources'

const LOOPBACK_IPS = new Set(['127.0.0.1', '[::1]'])
const LOOPBACK_HOSTS = new Set([...LOOPBACK_IPS, 'localhost'])
// A private-use scheme for native apps must hold a dot, as in com.example.app (RFC 8252).
const PRIVATE_SCHEME = /^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/

/** Which app schemes a redirect URI may use. */
export interface SchemeRules {
  /** Whether `com.example.app:` schemes are allowed. */
  readonly native: boolean
  /** Schemes without a dot that the provider lists in `appSchemes`. */
  readonly appSchemes: ReadonlySet<string>
}

/** Where a redirect goes: a site, a program on this device, or an app with its own scheme. */
export type RedirectKind = 'web' | 'loopback' | 'app'

/**
 * Whether a redirect URI may be registered: https, http on a loopback host, or an allowed app
 * scheme such as `com.example.app:/callback`. Fragments, user info and wildcards are refused.
 */
export function isAllowedRedirectURI(value: string, rules: SchemeRules): boolean {
  if (value.length > 2000 || value.includes('*')) return false
  const url = parseUrl(value)
  if (url?.hash !== '' || value.includes('#') || url.username || url.password) return false
  if (url.protocol === 'https:') return url.hostname !== ''
  if (url.protocol === 'http:') return LOOPBACK_HOSTS.has(url.hostname)
  if (rules.appSchemes.has(url.protocol.slice(0, -1))) return true
  return rules.native && PRIVATE_SCHEME.test(url.protocol)
}

/**
 * Whether the redirect URI in a request is one the client registered. The match is exact,
 * except that a loopback IP address may use any port, as native apps need (RFC 8252 §7.3).
 */
export function matchesRedirectURI(registered: readonly string[], given: string): boolean {
  if (registered.includes(given)) return true
  const url = parseUrl(given)
  if (url?.protocol !== 'http:' || !LOOPBACK_IPS.has(url.hostname)) return false
  if (given.includes('#') || url.username || url.password) return false
  return registered.some((entry) => {
    const known = parseUrl(entry)
    if (known?.protocol !== 'http:' || known.hostname !== url.hostname) return false
    return known.pathname === url.pathname && known.search === url.search
  })
}

/** What to tell the user about where they go next. */
export function describeRedirect(uri: string): { origin: string; kind: RedirectKind } {
  const url = new URL(uri)
  if (url.protocol === 'https:') return { origin: url.origin, kind: 'web' }
  if (url.protocol === 'http:') return { origin: url.origin, kind: 'loopback' }
  // The origin of an app scheme is the text "null", so its scheme is shown instead.
  return { origin: url.protocol, kind: 'app' }
}

/** The redirect URI with these parameters added to its query. */
export function withParams(uri: string, params: Readonly<Record<string, string | null>>): string {
  const url = new URL(uri)
  for (const [name, value] of Object.entries(params))
    if (value !== null) url.searchParams.set(name, value)
  return url.toString()
}
