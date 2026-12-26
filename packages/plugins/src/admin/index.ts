/**
 * User administration with impersonation.
 * @packageDocumentation
 */

export {
  type AdminStatements,
  adminAccessControl,
  adminStatements,
  adminUserRole,
  defaultAdminRoles,
  plainUserRole,
} from './access'
export { ADMIN_ERROR_CODES, type AdminErrorCode } from './errors'
export { type AdminEndpoints, type AdminFields, type AdminPermissions, admin } from './plugin'
export type {
  AdminApiKeyBody,
  AdminApiKeysQuery,
  AdminPermissionBody,
  BanUserBody,
  CreateUserBody,
  ListUsersQuery,
  RevokeUserSessionBody,
  SetPasswordBody,
  SetRoleBody,
  UpdateUserBody as AdminUpdateUserBody,
  UserIdBody,
  UserIdQuery,
} from './schemas'
export type { AdminOptions, AdminUser, UserPage } from './types'
