import type { AuthPlugin } from '../plugins/types'
import { STRICT_PATHS, STRICT_RULE } from '../rate-limit/rules'
import type {
  PathRule,
  RateLimitOptions,
  RateLimitRule,
  ResolvedRateLimit,
} from '../rate-limit/types'
import { canCount, type SecondaryStorage } from '../storage/secondary-storage'
import { fail } from './fail'

const STORAGES = ['memory', 'database', 'secondary-storage']

/**
 * Where counts go when the app doesn't say. Secondary storage that can't count atomically, or a
 * store of the app's own, means more than one server, so counts go to the shared database.
 */
function defaultStorage(options: RateLimitOptions, secondary: SecondaryStorage | undefined) {
  if (canCount(secondary)) return 'secondary-storage'
  return secondary || options.store ? 'database' : 'memory'
}

function checkRule(rule: unknown, name: string): RateLimitRule {
  const value = rule as Partial<RateLimitRule> | null
  const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0
  if (!value || !whole(value.window) || !whole(value.max))
    fail(name, 'use { window, max } with whole numbers above 0, or false.')
  return { window: value.window, max: value.max }
}

function checkPath(path: string, name: string): void {
  if (!path.startsWith('/')) fail(name, `"${path}" must start with "/".`)
}

/** Custom rules first, then plugin rules, then the built-in strict paths. */
function collectRules(options: RateLimitOptions, plugins: readonly AuthPlugin[]): PathRule[] {
  const custom = Object.entries(options.customRules ?? {}).map(([path, rule]): PathRule => {
    const name = `rateLimit.customRules["${path}"]`
    checkPath(path, name)
    return { path, rule: rule === false ? false : checkRule(rule, name) }
  })
  const fromPlugins = plugins.flatMap((plugin) =>
    (plugin.rateLimit ?? []).map((entry) => ({
      path: entry.path,
      rule: checkRule(entry, `plugins "${plugin.id}" rateLimit "${entry.path}"`),
    })),
  )
  const strict = STRICT_PATHS.map((path): PathRule => ({ path, rule: STRICT_RULE }))
  return [...custom, ...fromPlugins, ...strict]
}

function checkStorage(value: RateLimitOptions, secondary: SecondaryStorage | undefined): void {
  if (value.storage !== undefined && !STORAGES.includes(value.storage))
    fail('rateLimit.storage', 'use "memory", "database" or "secondary-storage".')
  if (value.storage !== 'secondary-storage') return
  if (!secondary)
    fail('rateLimit.storage', 'it is "secondary-storage" but secondaryStorage is not set.')
  if (!canCount(secondary))
    fail(
      'rateLimit.storage',
      'secondaryStorage has no increment(), so parallel requests could share one count. ' +
        'Add increment() (Redis INCR), use durableObjectRateLimit on Workers, or "database".',
    )
}

/**
 * Validates the `rateLimit` option and fills in defaults. Counts go to secondary storage by
 * default only when it can count atomically; otherwise to the database, shared by every server.
 */
export function resolveRateLimit(
  options: RateLimitOptions | undefined,
  plugins: readonly AuthPlugin[],
  secondary: SecondaryStorage | undefined,
): ResolvedRateLimit {
  const value = options ?? {}
  checkStorage(value, secondary)
  if (value.store !== undefined && typeof value.store?.hit !== 'function')
    fail('rateLimit.store', 'it needs a hit(key, rule, now) method.')
  const withoutIp = value.withoutIp ?? 'shared'
  if (withoutIp !== 'shared' && withoutIp !== 'skip')
    fail('rateLimit.withoutIp', 'use "shared" or "skip".')
  return {
    withoutIp,
    enabled: value.enabled ?? true,
    store: value.store,
    storage: value.storage ?? defaultStorage(value, secondary),
    defaultRule: checkRule(
      { window: value.window ?? 60, max: value.max ?? 100 },
      'rateLimit.window and rateLimit.max',
    ),
    rules: collectRules(value, plugins),
  }
}
