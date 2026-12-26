import { type AuthContext, type AuthPlugin, AuthwardError, type SessionData } from '@authward/core'
import { parseRoles } from '../access/access'
import { type ResolvedOrganization, resolveOrganization } from './settings'
import type { Member, Organization, OrganizationSettings } from './types'

/** Extra checks a plugin such as `sso` adds to every organization. */
export interface OrganizationGuard {
  /** Throws when this session may not open the organization. */
  readonly open: (
    context: AuthContext,
    access: SessionData & { readonly organization: Organization; readonly member: Member },
  ) => Promise<void>
  /** Throws when new security settings can't work, such as SSO with no connection. */
  readonly change: (
    context: AuthContext,
    organizationId: string,
    next: OrganizationSettings,
  ) => Promise<void>
}

const settingsByPlugin = new WeakMap<AuthPlugin, ResolvedOrganization>()
const guards = new WeakMap<AuthContext, OrganizationGuard>()

/** Lets plugins that build on organizations read this plugin's settings. */
export function registerOrganizationSettings(
  plugin: AuthPlugin,
  settings: ResolvedOrganization,
): void {
  settingsByPlugin.set(plugin, settings)
}

/** The settings of the organization plugin in use, such as its roles and creator role. */
export function organizationSettings(context: AuthContext): ResolvedOrganization {
  const plugin = context.resolved.plugins.find((item) => item.id === 'organization')
  return (plugin && settingsByPlugin.get(plugin)) ?? resolveOrganization({})
}

/**
 * Refuses a role in another plugin's options that the organization plugin doesn't know. It would
 * grant nothing, until someone made a role with that name.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function requireKnownRole(context: AuthContext, plugin: string, role: string): void {
  const { roles } = organizationSettings(context)
  const unknown = parseRoles(role).find((name) => !Object.hasOwn(roles, name))
  if (unknown !== undefined)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: `${plugin}: the role "${unknown}" is not one of the organization plugin's roles.`,
    })
}

/** Adds the checks of a plugin that builds on organizations. */
export function registerOrganizationGuard(context: AuthContext, guard: OrganizationGuard): void {
  guards.set(context, guard)
}

/** The checks added to organizations, if any. */
export function organizationGuard(context: AuthContext): OrganizationGuard | undefined {
  return guards.get(context)
}
