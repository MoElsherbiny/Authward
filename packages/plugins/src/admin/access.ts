import { createAccessControl, type Role } from '../access/access'

/** What the admin plugin can allow. Roles grant a subset of these. */
export const adminStatements: {
  readonly user: readonly [
    'create',
    'list',
    'get',
    'update',
    'set-role',
    'ban',
    'impersonate',
    'delete',
    'set-password',
  ]
  readonly session: readonly ['list', 'revoke']
  readonly 'api-key': readonly ['list', 'revoke']
  readonly 'audit-log': readonly ['read']
  readonly organization: readonly ['list']
  readonly sso: readonly ['list']
  readonly webhook: readonly ['list', 'replay']
} = {
  user: [
    'create',
    'list',
    'get',
    'update',
    'set-role',
    'ban',
    'impersonate',
    'delete',
    'set-password',
  ],
  session: ['list', 'revoke'],
  'api-key': ['list', 'revoke'],
  'audit-log': ['read'],
  organization: ['list'],
  sso: ['list'],
  webhook: ['list', 'replay'],
} as const

/** The admin statements as a type, for custom roles. */
export type AdminStatements = typeof adminStatements

const ac = createAccessControl(adminStatements)

/** Every admin permission. */
export const adminUserRole: Role<AdminStatements> = ac.newRole({
  user: [...adminStatements.user],
  session: [...adminStatements.session],
  'api-key': [...adminStatements['api-key']],
  'audit-log': [...adminStatements['audit-log']],
  organization: [...adminStatements.organization],
  sso: [...adminStatements.sso],
  webhook: [...adminStatements.webhook],
})

/** No admin permissions: what ordinary users have. */
export const plainUserRole: Role<AdminStatements> = ac.newRole({})

/** The built-in roles: `admin` can do everything, `user` nothing. */
export const defaultAdminRoles: Readonly<Record<string, Role<AdminStatements>>> = {
  admin: adminUserRole,
  user: plainUserRole,
}

/** Makes custom admin roles, such as a support role that may only list and ban users. */
export const adminAccessControl: ReturnType<typeof createAccessControl<AdminStatements>> = ac
