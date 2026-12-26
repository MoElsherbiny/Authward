/** One star, inside the first label only: `https://*.example.com` or `https://pr-*.example.com`. */
const PATTERN =
  /^(https?):\/\/([a-z0-9-]*)\*([a-z0-9-]*)\.((?:[a-z0-9-]+\.)*[a-z0-9-]+)(?::(\d{1,5}))?$/

/** Second-level names that registries sell under, such as `co.uk` and `com.au`. */
const REGISTRY_SUFFIX = /^(?:ac|co|com|edu|go|gov|gob|mil|ne|net|or|org)\.[a-z]{2}$/

/**
 * Hosts where anyone can get a name next to yours. A star there would trust strangers. The
 * list covers common hosts, not every one: only use a star under a domain you own.
 */
const SHARED_SUFFIXES: readonly string[] = [
  'amplifyapp.com',
  'appspot.com',
  'azurestaticapps.net',
  'azurewebsites.net',
  'cloudfront.net',
  'deno.dev',
  'deno.net',
  'firebaseapp.com',
  'fly.dev',
  'github.io',
  'gitlab.io',
  'herokuapp.com',
  'loca.lt',
  'netlify.app',
  'ngrok-free.app',
  'ngrok-free.dev',
  'ngrok.app',
  'ngrok.dev',
  'ngrok.io',
  'onrender.com',
  'pages.dev',
  'railway.app',
  'replit.app',
  'run.app',
  'surge.sh',
  'trycloudflare.com',
  'vercel.app',
  'web.app',
  'workers.dev',
]

/** Reads an exact origin such as `https://app.example.com`, or `null` when it is not one. */
function exactOrigin(value: string): string | null {
  try {
    const { origin } = new URL(value)
    return origin !== 'null' && origin === value.replace(/\/$/, '') ? origin : null
  } catch {
    return null
  }
}

const isLocal = (host: string): boolean => host === 'localhost' || host.endsWith('.localhost')

const isShared = (host: string): boolean =>
  !host.includes('.') ||
  REGISTRY_SUFFIX.test(host) ||
  SHARED_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))

/** Which patterns {@link readOriginPattern} takes. */
export interface PatternRules {
  /**
   * Allows a star on a shared host such as `vercel.app` when the label also has at least four
   * fixed characters. Only for callers that check a signature too.
   */
  readonly allowSharedHosts?: boolean
}

/**
 * Checks one trusted origin: exact, or with one star in the first label. A star never matches
 * a dot, needs https away from localhost, and is refused where strangers can get a name.
 * @returns the origin or pattern to keep, or the reason it is refused
 */
export function readOriginPattern(
  value: string,
  rules: PatternRules = {},
): { readonly origin: string } | { readonly problem: string } {
  if (!value.includes('*')) {
    const origin = exactOrigin(value)
    return origin ? { origin } : { problem: 'is not an origin such as https://app.example.com.' }
  }
  const match = PATTERN.exec(value)
  if (!match)
    return { problem: 'may hold one "*", in its first label, such as https://*.example.com.' }
  const [, scheme, before = '', after = '', host = ''] = match
  if (isLocal(host)) return { origin: value }
  if (scheme !== 'https') return { problem: 'must use https with a "*".' }
  if (!isShared(host)) return { origin: value }
  if (rules.allowSharedHosts && host.includes('.') && `${before}${after}`.length >= 4)
    return { origin: value }
  return {
    problem: `would trust other people's sites: anyone can get a name under ${host}. List exact origins.`,
  }
}

/** A star stands for letters, digits and hyphens only, so it can't reach past its label. */
function matchesStar(origin: string, pattern: string): boolean {
  const [start = '', end = ''] = pattern.split('*')
  if (!origin.startsWith(start) || !origin.endsWith(end)) return false
  return /^[a-z0-9-]+$/.test(origin.slice(start.length, origin.length - end.length))
}

/**
 * Whether an origin is one of these trusted origins.
 * @param trusted exact origins and patterns already checked by {@link readOriginPattern}
 */
export function isTrustedOrigin(origin: string, trusted: Iterable<string>): boolean {
  for (const entry of trusted)
    if (entry === origin || (entry.includes('*') && matchesStar(origin, entry))) return true
  return false
}
