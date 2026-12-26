import { type AuthPlugin, AuthwardError, coreEndpoints, type EndpointRecord } from '@authward/core'
import { defaultAdminRoles } from './access'
import type { AdminOptions, ResolvedAdmin } from './types'

/**
 * Checks `impersonationAllowedPaths` against the routes that exist: a typo would open nothing,
 * and a route that gives access or changes a way in can never be opened. Each route says which
 * it is with `blockImpersonation` or `stepUp`, so plugins of your own are covered too.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function checkAllowedPaths(settings: ResolvedAdmin, plugins: readonly AuthPlugin[]): void {
  const endpoints = [
    ...Object.values(coreEndpoints as EndpointRecord),
    ...plugins.flatMap((plugin) => Object.values(plugin.endpoints ?? {})),
  ]
  for (const path of settings.impersonationAllowedPaths) {
    const found = endpoints.filter((endpoint) => endpoint.path === path)
    if (found.length === 0)
      throw invalid(`impersonationAllowedPaths: "${path}" is not the path of any route.`)
    if (found.some(({ config }) => config.blockImpersonation || config.stepUp))
      throw invalid(`impersonationAllowedPaths: "${path}" can never be opened to impersonation.`)
  }
}

function invalid(message: string): AuthwardError {
  return new AuthwardError('INVALID_OPTIONS', { message: `Invalid option admin.${message}` })
}

/**
 * Fills in defaults and checks the options when the plugin is made.
 * @throws AuthwardError INVALID_OPTIONS for a bad duration or an unknown default role
 */
export function resolveAdmin(options: AdminOptions): ResolvedAdmin {
  const roles = options.roles ?? defaultAdminRoles
  const defaultRole = options.defaultRole ?? 'user'
  if (!Object.hasOwn(roles, defaultRole))
    throw invalid(`defaultRole: "${defaultRole}" is not one of the roles.`)
  const seconds = options.impersonationSessionDuration ?? 3600
  if (!(Number.isInteger(seconds) && seconds >= 60 && seconds <= 86_400))
    throw invalid('impersonationSessionDuration: use whole seconds from 60 to 86400.')
  const stepUp = options.stepUpWithin ?? 600
  if (stepUp !== false && !(Number.isInteger(stepUp) && stepUp >= 30 && stepUp <= 3600))
    throw invalid('stepUpWithin: use whole seconds from 30 to 3600, or false.')
  return {
    roles,
    defaultRole,
    adminUserIds: new Set(options.adminUserIds ?? []),
    impersonationSeconds: seconds,
    allowImpersonatingAdmins: options.allowImpersonatingAdmins ?? false,
    impersonationAllowedPaths: new Set(options.impersonationAllowedPaths ?? []),
    stepUpWithin: stepUp,
  }
}
