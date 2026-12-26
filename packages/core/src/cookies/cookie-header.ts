/** Attributes for a `Set-Cookie` header. `maxAge` is in seconds. */
export interface CookieAttributes {
  readonly maxAge?: number
  readonly domain?: string
  readonly path?: string
  readonly secure?: boolean
  readonly httpOnly?: boolean
  readonly sameSite?: 'Strict' | 'Lax' | 'None'
  /** Keys the cookie to the top-level site (CHIPS). */
  readonly partitioned?: boolean
}

// RFC 6265 cookie-name token: visible ASCII except separators.
const NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Parses a `Cookie` request header. When a name appears twice, the first value wins,
 * which is the one with the most specific path.
 */
export function parseCookies(header: string | null | undefined): Map<string, string> {
  const cookies = new Map<string, string>()
  if (!header) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const name = part.slice(0, index).trim()
    let value = part.slice(index + 1).trim()
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2)
      value = value.slice(1, -1)
    if (name && !cookies.has(name)) cookies.set(name, decode(value))
  }
  return cookies
}

/**
 * Builds a `Set-Cookie` header value.
 * @throws TypeError when the name is not a valid cookie name
 */
export function serializeCookie(name: string, value: string, attrs: CookieAttributes = {}): string {
  if (!NAME_PATTERN.test(name)) throw new TypeError(`"${name}" is not a valid cookie name.`)
  const parts = [`${name}=${encodeURIComponent(value)}`]
  if (attrs.maxAge !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(attrs.maxAge))}`)
  if (attrs.domain) parts.push(`Domain=${attrs.domain}`)
  parts.push(`Path=${attrs.path ?? '/'}`)
  if (attrs.secure) parts.push('Secure')
  if (attrs.httpOnly) parts.push('HttpOnly')
  if (attrs.sameSite) parts.push(`SameSite=${attrs.sameSite}`)
  if (attrs.partitioned) parts.push('Partitioned')
  return parts.join('; ')
}
