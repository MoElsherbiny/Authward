import { AuthwardError } from '@authward/core'
import type { AccessControl, Role } from '../access/access'
import { defaultAccessControl, defaultRoles } from '../access/defaults'
import type { OrganizationOptions, RelationRules } from './types'

/** {@link OrganizationOptions} with defaults. */
export interface ResolvedOrganization {
  readonly options: OrganizationOptions
  readonly roles: Readonly<Record<string, Pick<Role, 'statements'>>>
  readonly creatorRole: string
  readonly organizationLimit: number
  readonly membershipLimit: number
  readonly invitationLimit: number
  readonly invitationExpiresIn: number
  readonly teams: boolean
  readonly maxTeams: number
  readonly autoJoinRole: string
  readonly requireVerifiedInvitee: boolean
  readonly accessControl: AccessControl
  readonly maxCustomRoles: number
  readonly relations: RelationRules
  readonly stepUpWithin: number | false
  readonly deleteEmptyOrganizations: boolean
}

/** Checks the options and fills in defaults. */
export function resolveOrganization(options: OrganizationOptions): ResolvedOrganization {
  const roles = options.roles ?? defaultRoles
  const creatorRole = options.creatorRole ?? 'owner'
  const autoJoinRole = options.autoJoinRole ?? 'member'
  const badName = Object.keys(roles).find((name) => !/^[A-Za-z0-9_-]{1,64}$/.test(name))
  if (badName !== undefined)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: `Invalid option "organization.roles": "${badName}" may use only letters, digits, dashes and underscores.`,
    })
  for (const [name, role] of [
    ['creatorRole', creatorRole],
    ['autoJoinRole', autoJoinRole],
  ] as const)
    if (!Object.hasOwn(roles, role))
      throw new AuthwardError('INVALID_OPTIONS', {
        message: `Invalid option "organization.${name}": "${role}" is not in roles.`,
      })
  const whole = (name: string, value: number | undefined, fallback: number): number => {
    if (value === undefined) return fallback
    if (!Number.isInteger(value) || value < 1)
      throw new AuthwardError('INVALID_OPTIONS', {
        message: `Invalid option "organization.${name}": use a whole number above 0.`,
      })
    return value
  }
  return {
    options,
    roles,
    creatorRole,
    organizationLimit: whole('organizationLimit', options.organizationLimit, 10),
    membershipLimit: whole('membershipLimit', options.membershipLimit, 100),
    invitationLimit: whole('invitationLimit', options.invitationLimit, 100),
    invitationExpiresIn: whole('invitationExpiresIn', options.invitationExpiresIn, 172_800),
    teams: options.teams?.enabled !== false,
    maxTeams: whole('teams.maxTeams', options.teams?.maxTeams, 50),
    autoJoinRole,
    requireVerifiedInvitee: options.requireEmailVerificationOnInvitation !== false,
    accessControl: options.accessControl ?? defaultAccessControl,
    maxCustomRoles: whole('maxCustomRoles', options.maxCustomRoles, 50),
    relations: options.relations ?? {},
    stepUpWithin:
      options.stepUpWithin === undefined || options.stepUpWithin === false
        ? false
        : whole('stepUpWithin', options.stepUpWithin, 600),
    deleteEmptyOrganizations: options.deleteEmptyOrganizations === true,
  }
}
