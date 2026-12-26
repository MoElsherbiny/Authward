import { isTrustedOrigin, readOriginPattern } from '../options/origin-pattern'
import type { OriginInput } from '../options/url-types'
import type { AuthContext } from './context'

const LOCAL_HOST = /^(?:localhost|[a-z0-9-]+\.localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i

/** The origin a call says it came in on. It can be forged, so match it before using it. */
function claimedOrigin({ request, headers }: OriginInput): string | null {
  if (request) return new URL(request.url).origin
  const host = headers.get('x-forwarded-host') ?? headers.get('host')
  if (!host || !/^[a-z0-9.:[\]-]+$/i.test(host)) return null
  try {
    return new URL(`${LOCAL_HOST.test(host) ? 'http' : 'https'}://${host}`).origin
  } catch {
    return null
  }
}

async function baseURLOf(context: AuthContext, input: OriginInput): Promise<string | undefined> {
  const { baseURLFor, baseURL } = context.resolved
  if (!baseURLFor) return baseURL
  if (typeof baseURLFor === 'function') {
    const given = await baseURLFor(input)
    if (given === undefined) return undefined
    const url = URL.canParse(given) ? new URL(given) : null
    if (url && (url.protocol === 'https:' || url.protocol === 'http:')) return url.origin
    context.logger.error('baseURL returned something that is not an http or https URL.')
    return undefined
  }
  const claimed = claimedOrigin(input)
  return claimed && isTrustedOrigin(claimed, baseURLFor.allowed) ? claimed : baseURLFor.fallback
}

async function trustedOriginsOf(context: AuthContext, input: OriginInput): Promise<string[]> {
  const { trustedOrigins, trustedOriginsFor } = context.resolved
  if (!trustedOriginsFor) return [...trustedOrigins]
  const kept: string[] = []
  for (const value of await trustedOriginsFor(input)) {
    const read = readOriginPattern(value)
    if ('origin' in read) kept.push(read.origin)
    else context.logger.warn(`trustedOrigins: skipped "${value}", which ${read.problem}`)
  }
  return kept
}

/**
 * The context for one call. When `baseURL` or `trustedOrigins` depends on the request, it is
 * a copy with both worked out; otherwise it is the shared context itself.
 */
export async function contextForCall(
  context: AuthContext,
  input: OriginInput,
): Promise<AuthContext> {
  const { baseURLFor, trustedOriginsFor } = context.resolved
  if (!baseURLFor && !trustedOriginsFor) return context
  return {
    ...context,
    baseURL: await baseURLOf(context, input),
    trustedOrigins: await trustedOriginsOf(context, input),
  }
}
