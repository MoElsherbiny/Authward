/** One `Set-Cookie` header line, read into the parts framework cookie stores take. */
export interface ParsedSetCookie {
  readonly name: string
  /** The value, URL-decoded. Framework cookie stores encode it again. */
  readonly value: string
  readonly options: SetCookieOptions
}

/** Cookie settings in the lower-case shape SvelteKit, Astro, Nuxt and Next.js take. */
export interface SetCookieOptions {
  /** The path the cookie is sent for. */
  path?: string
  /** The domain the cookie is sent to. Leave it out to keep the cookie on this host only. */
  domain?: string
  /** Seconds. `0` deletes the cookie. */
  maxAge?: number
  /** When the cookie expires, as a date. */
  expires?: Date
  /** Hides the cookie from page scripts. */
  httpOnly?: boolean
  /** Sends the cookie over HTTPS only. */
  secure?: boolean
  /** When other sites may send the cookie along. */
  sameSite?: 'lax' | 'strict' | 'none'
  /** Keys the cookie to the top-level site (CHIPS), for embedded apps. */
  partitioned?: boolean
}

const SAME_SITE = new Set(['lax', 'strict', 'none'])

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function applyAttribute(options: SetCookieOptions, attribute: string): void {
  const index = attribute.indexOf('=')
  const key = (index < 0 ? attribute : attribute.slice(0, index)).trim().toLowerCase()
  const value = index < 0 ? '' : attribute.slice(index + 1).trim()
  if (key === 'path') options.path = value
  else if (key === 'domain') options.domain = value
  else if (key === 'max-age' && /^-?\d+$/.test(value)) options.maxAge = Number(value)
  else if (key === 'expires' && !Number.isNaN(Date.parse(value))) options.expires = new Date(value)
  else if (key === 'httponly') options.httpOnly = true
  else if (key === 'secure') options.secure = true
  else if (key === 'partitioned') options.partitioned = true
  else if (key === 'samesite' && SAME_SITE.has(value.toLowerCase()))
    options.sameSite = value.toLowerCase() as NonNullable<SetCookieOptions['sameSite']>
}

/**
 * Reads one `Set-Cookie` header line. Returns `null` for a line with no cookie name, so a
 * broken header is skipped instead of setting a cookie with an empty name.
 */
export function parseSetCookie(line: string): ParsedSetCookie | null {
  const [pair = '', ...attributes] = line.split(';')
  const index = pair.indexOf('=')
  const name = index < 0 ? '' : pair.slice(0, index).trim()
  if (!name) return null
  const options: SetCookieOptions = {}
  for (const attribute of attributes) applyAttribute(options, attribute)
  return { name, value: decode(pair.slice(index + 1).trim()), options }
}

/**
 * Calls `set` once for every cookie a response sets, for frameworks whose server actions
 * write cookies through their own store instead of the response.
 */
export function forEachSetCookie(
  response: Response,
  set: (name: string, value: string, options: SetCookieOptions) => void,
): void {
  for (const line of response.headers.getSetCookie()) {
    const parsed = parseSetCookie(line)
    if (parsed) set(parsed.name, parsed.value, parsed.options)
  }
}
