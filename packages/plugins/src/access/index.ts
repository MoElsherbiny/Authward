/**
 * Access control: roles, statements and permission checks.
 * @packageDocumentation
 */

export {
  type AccessControl,
  createAccessControl,
  type Grants,
  hasPermission,
  type PermissionRequest,
  parseRoles,
  type Role,
  type Statements,
} from './access'
export {
  adminRole,
  type DefaultStatements,
  defaultAccessControl,
  defaultRoles,
  defaultStatements,
  memberRole,
  ownerRole,
} from './defaults'
