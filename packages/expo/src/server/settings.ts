import { AuthwardError } from '@authward/core'

/** Settings for {@link expo}. */
export interface ExpoOptions {
  /**
   * Custom URL schemes the app registered, such as `myapp`. A sign-in may only return to
   * `myapp://...`. Universal links (https on a trusted origin) are always allowed and are
   * the safer choice, because no other app can claim them.
   */
  readonly schemes?: readonly string[]
  /** Seconds the one-time code lives between the browser and the app. Default 60, at most 300. */
  readonly codeExpiresIn?: number
  /**
   * A web page, on a trusted origin, that shows the second step when the user has two-factor
   * sign-in on. It gets `?challenge=` and `?next=`, and sends the browser to `next` when done.
   * Without it, such a sign-in returns `?error=two_factor_required` to the app.
   */
  readonly twoFactorPage?: string
  /**
   * Also allow desktop apps' loopback links, `http://127.0.0.1:<port>/...` and
   * `http://[::1]:<port>/...` with any port (RFC 8252, section 7.3). Default `false`.
   * `localhost` is never allowed, because a hosts file or DNS can point it elsewhere.
   */
  readonly loopback?: boolean
}

/** {@link ExpoOptions} with defaults applied and checked. */
export interface ResolvedExpo {
  readonly schemes: ReadonlySet<string>
  readonly codeExpiresIn: number
  readonly twoFactorPage: string | undefined
  readonly loopback: boolean
}

/** Schemes that browsers or the platform own, which an app must never claim here. */
const RESERVED = new Set([
  'http',
  'https',
  'javascript',
  'data',
  'file',
  'blob',
  'about',
  'vbscript',
  'intent',
  'content',
  'ftp',
  'ws',
  'wss',
])

const invalid = (message: string): AuthwardError =>
  new AuthwardError('INVALID_OPTIONS', { message: `expo: ${message}` })

function checkScheme(scheme: string): string {
  const lower = scheme.toLowerCase()
  if (!/^[a-z][a-z0-9+.-]{1,63}$/.test(lower)) throw invalid(`"${scheme}" is not a URL scheme`)
  if (RESERVED.has(lower)) throw invalid(`"${scheme}" belongs to the browser or the platform`)
  return lower
}

/**
 * Applies defaults and checks the options.
 * @throws AuthwardError INVALID_OPTIONS for a reserved or malformed scheme or a bad lifetime
 */
export function resolveExpo(options: ExpoOptions): ResolvedExpo {
  const codeExpiresIn = options.codeExpiresIn ?? 60
  if (!Number.isInteger(codeExpiresIn) || codeExpiresIn < 10 || codeExpiresIn > 300)
    throw invalid('codeExpiresIn must be a whole number from 10 to 300')
  return {
    schemes: new Set((options.schemes ?? []).map(checkScheme)),
    codeExpiresIn,
    twoFactorPage: options.twoFactorPage,
    loopback: options.loopback === true,
  }
}
