import { AuthwardError } from '@authward/core'
import type { ApiKeyOptions, ApiKeyPermissions, ResolvedApiKey } from './types'

const DAY = 86_400
const NAME = /^[a-z][a-z0-9-]{0,39}$/

function fail(message: string): never {
  throw new AuthwardError('INTERNAL_ERROR', { message: `apiKey: ${message}` })
}

function checkPermissions(permissions: ApiKeyPermissions, label: string): ApiKeyPermissions {
  for (const [resource, actions] of Object.entries(permissions)) {
    if (!NAME.test(resource) || !actions.every((action) => NAME.test(action)))
      fail(`${label} must use lower-case names, such as { project: ['read'] }.`)
  }
  return permissions
}

function whole(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max)
    fail(`${label} must be a whole number from ${min} to ${max}.`)
  return value
}

function grantable(
  given: NonNullable<ApiKeyOptions['grantablePermissions']>,
): ResolvedApiKey['grantablePermissions'] {
  if (typeof given === 'function') return async (owner) => given(owner)
  const fixed = checkPermissions(given, 'grantablePermissions')
  return async () => fixed
}

/** Fills in defaults and refuses unsafe options at start-up. */
export function resolveApiKey(options: ApiKeyOptions): ResolvedApiKey {
  const prefix = options.prefix ?? 'agk_'
  if (!/^[a-z][a-z0-9]{1,9}_$/.test(prefix))
    fail('prefix must be 2 to 10 lower-case letters or digits followed by "_", such as "agk_".')
  const maxExpiresIn = whole(options.maxExpiresIn ?? 365 * DAY, 60, 10 * 365 * DAY, 'maxExpiresIn')
  const defaultExpiresIn = whole(
    options.defaultExpiresIn ?? 90 * DAY,
    60,
    maxExpiresIn,
    'defaultExpiresIn',
  )
  const limit = options.rateLimit ?? { window: 60, max: 100 }
  return {
    prefix,
    defaultExpiresIn,
    maxExpiresIn,
    allowNoExpiry: options.allowNoExpiry ?? false,
    maxKeysPerUser: whole(options.maxKeysPerUser ?? 50, 1, 1000, 'maxKeysPerUser'),
    defaultPermissions: checkPermissions(options.defaultPermissions ?? {}, 'defaultPermissions'),
    maxKeysPerOrganization: whole(
      options.maxKeysPerOrganization ?? 50,
      1,
      1000,
      'maxKeysPerOrganization',
    ),
    grantablePermissions: grantable(options.grantablePermissions ?? {}),
    authorize: options.authorize,
    rateLimit:
      limit === false
        ? false
        : {
            window: whole(limit.window, 1, DAY, 'rateLimit.window'),
            max: whole(limit.max, 1, 1_000_000, 'rateLimit.max'),
          },
  }
}

/** True when every action in `wanted` is in `held`. */
export function covers(held: ApiKeyPermissions, wanted: ApiKeyPermissions): boolean {
  return Object.entries(wanted).every(([resource, actions]) => {
    const granted = Object.hasOwn(held, resource) ? held[resource] : undefined
    return actions.every((action) => granted?.includes(action) === true)
  })
}

/** Joins two permission sets. */
export function mergePermissions(a: ApiKeyPermissions, b: ApiKeyPermissions): ApiKeyPermissions {
  const out: Record<string, string[]> = {}
  for (const set of [a, b])
    for (const [resource, actions] of Object.entries(set))
      out[resource] = [...new Set([...(out[resource] ?? []), ...actions])]
  return out
}

/** The permissions in both sets. */
export function intersectPermissions(
  a: ApiKeyPermissions,
  b: ApiKeyPermissions,
): ApiKeyPermissions {
  const out: Record<string, string[]> = {}
  for (const [resource, actions] of Object.entries(a)) {
    const other = Object.hasOwn(b, resource) ? b[resource] : undefined
    const both = actions.filter((action) => other?.includes(action))
    if (both.length > 0) out[resource] = both
  }
  return out
}
