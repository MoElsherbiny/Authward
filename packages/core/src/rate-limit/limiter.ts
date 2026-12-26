import type { AuthContext } from '../services/context'
import { clientIpOf } from '../session/client-ip'
import { canCount } from '../storage/secondary-storage'
import { rateLimitKey } from './ip-key'
import { ruleFor } from './rules'
import { databaseRateLimitStore, memoryRateLimitStore, secondaryRateLimitStore } from './stores'
import type { RateLimitRule, RateLimitStore, ResolvedRateLimit } from './types'

/** Checks HTTP requests against the rate limits. `auth.api` calls are never limited. */
export interface RateLimiter {
  /**
   * Counts one request.
   * @returns `null` when it is allowed, or the seconds to wait when it is over the limit
   */
  check(request: Request, path: string): Promise<number | null>
}

function storeFor(settings: ResolvedRateLimit, context: AuthContext): RateLimitStore {
  if (settings.store) return settings.store
  if (settings.storage === 'database') return databaseRateLimitStore(context.store)
  const secondary = context.resolved.secondaryStorage
  if (settings.storage === 'secondary-storage' && canCount(secondary))
    return secondaryRateLimitStore(secondary)
  return memoryRateLimitStore()
}

/** How much more traffic a path takes when every client without an address shares one count. */
const SHARED_FACTOR = 20

/** The limit for clients without an address, or `null` when they are not counted. */
function sharedLimit(settings: ResolvedRateLimit, rule: RateLimitRule): RateLimitRule | null {
  if (settings.withoutIp === 'skip' || rule === settings.defaultRule) return null
  return { ...rule, max: rule.max * SHARED_FACTOR }
}

const NOT_CONFIGURED =
  'No client IP is known, so everyone shares one looser limit on sign-in paths. ' +
  'Set advanced.ipAddressHeaders for your host.'
const NOT_AN_ADDRESS =
  'advanced.ipAddressHeaders is set, but a request came without a valid address in those ' +
  'headers. Check the header names and advanced.trustedProxies.'

/**
 * Creates the rate limiter. Requests are counted per client IP and path, with IPv6
 * addresses grouped by /64. When the IP is unknown, paths with a rule of their own, such as
 * sign-in, share one count with 20 times the limit, so they are never unlimited; other paths
 * are not counted, because one busy page could then block everyone.
 */
export function createRateLimiter(context: AuthContext): RateLimiter {
  const settings = context.resolved.rateLimit
  const store = storeFor(settings, context)
  let warned = false
  const warnOnce = (): void => {
    if (warned) return
    warned = true
    const configured = context.resolved.ipAddressHeaders.length > 0
    context.logger.warn(configured ? NOT_AN_ADDRESS : NOT_CONFIGURED)
  }
  return {
    async check(request, path) {
      const rule = settings.enabled && ruleFor(settings.rules, settings.defaultRule, path)
      if (!rule) return null
      const ip = clientIpOf({ context, request })
      if (!ip) warnOnce()
      const limit = ip ? rule : sharedLimit(settings, rule)
      if (!limit) return null
      const client = ip ? rateLimitKey(ip) : 'unknown'
      const now = context.now().getTime()
      const hit = await store.hit(`${client}|${path}`, limit, now)
      if (hit.count <= limit.max) return null
      return Math.max(1, Math.ceil((hit.resetAt - now) / 1000))
    },
  }
}
