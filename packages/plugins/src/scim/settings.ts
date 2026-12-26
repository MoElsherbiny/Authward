import { type AuthContext, AuthwardError } from '@authward/core'
import { organizationSettings, requireKnownRole } from '../organization/registry'
import { isOwner } from '../organization/service'
import type { ScimOptions } from './types'

/** {@link ScimOptions} with defaults filled in. */
export interface ResolvedScim {
  readonly defaultRole: string
  /** `null` follows the organization plugin's limit. */
  readonly membershipLimit: number | null
  readonly maximumTokens: number
  readonly tokenLifetime: number
  readonly allowEmailChange: boolean
  readonly revokeCredentialsOnRemove: boolean
  /** Group name, lower-cased, and its role, in the order given. */
  readonly groupRoles: ReadonlyArray<readonly [string, string]>
}

const DAY = 86_400

function fail(message: string): never {
  throw new AuthwardError('INVALID_OPTIONS', { message: `scim: ${message}` })
}

function groupRoles(map: Readonly<Record<string, string>> = {}): Array<[string, string]> {
  const entries = Object.entries(map)
  if (entries.length > 100) fail('groupRoles can map at most 100 groups.')
  return entries.map(([group, role]) => {
    const name = group.trim().toLowerCase()
    if (name === '' || role.trim() === '') fail('groupRoles needs group names and roles.')
    return [name, role.trim()]
  })
}

function whole(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
) {
  const chosen = value ?? fallback
  if (!Number.isInteger(chosen) || chosen < min || chosen > max)
    fail(`${name} must be a whole number from ${min} to ${max}.`)
  return chosen
}

/** Checks the options and fills in defaults. */
export function resolveScim(options: ScimOptions = {}): ResolvedScim {
  const defaultRole = (options.defaultRole ?? 'member').trim()
  if (defaultRole === '') fail('defaultRole cannot be empty.')
  return {
    defaultRole,
    membershipLimit:
      options.membershipLimit === undefined
        ? null
        : whole(options.membershipLimit, 100, 1, 100_000, 'membershipLimit'),
    maximumTokens: whole(options.maximumTokens, 3, 1, 20, 'maximumTokens'),
    tokenLifetime: whole(options.tokenLifetime, 365 * DAY, DAY, 730 * DAY, 'tokenLifetime'),
    allowEmailChange: options.allowEmailChange === true,
    revokeCredentialsOnRemove: options.revokeCredentialsOnRemove === true,
    groupRoles: groupRoles(options.groupRoles),
  }
}

/**
 * Checks the roles against the organization plugin's: each must exist there, and none may be
 * the one that makes someone an owner, whatever it is called.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function checkScimRoles(context: AuthContext, settings: ResolvedScim): void {
  const organization = organizationSettings(context)
  for (const role of [settings.defaultRole, ...settings.groupRoles.map(([, mapped]) => mapped)]) {
    if (isOwner(organization, role)) fail('defaultRole and groupRoles cannot give an owner role.')
    requireKnownRole(context, 'scim', role)
  }
}
