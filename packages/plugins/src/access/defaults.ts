import { type AccessControl, createAccessControl, type Role } from './access'

/**
 * What the built-in routes check. Add your own resources next to these. `relation` is for your
 * own routes: relations are written from the server, where no role is checked.
 */
export const defaultStatements: {
  readonly organization: readonly ['update', 'delete']
  readonly member: readonly ['create', 'update', 'delete']
  readonly invitation: readonly ['create', 'cancel']
  readonly team: readonly ['create', 'update', 'delete']
  readonly role: readonly ['create', 'update', 'delete']
  readonly relation: readonly ['create', 'delete']
  readonly 'api-key': readonly ['create', 'read', 'update', 'delete']
} = {
  organization: ['update', 'delete'],
  member: ['create', 'update', 'delete'],
  invitation: ['create', 'cancel'],
  team: ['create', 'update', 'delete'],
  role: ['create', 'update', 'delete'],
  relation: ['create', 'delete'],
  'api-key': ['create', 'read', 'update', 'delete'],
}

/** The built-in statements. */
export type DefaultStatements = typeof defaultStatements

/** The access control set for the built-in statements. */
export const defaultAccessControl: AccessControl<DefaultStatements> =
  /* @__PURE__ */ createAccessControl(defaultStatements)

/** Can do everything, including deleting the organization and naming other owners. */
export const ownerRole: Role<DefaultStatements> = /* @__PURE__ */ defaultAccessControl.newRole(
  defaultStatements,
)

/** Runs the organization day to day, but can't delete it. */
export const adminRole: Role<DefaultStatements> = /* @__PURE__ */ defaultAccessControl.newRole({
  organization: ['update'],
  member: ['create', 'update', 'delete'],
  invitation: ['create', 'cancel'],
  team: ['create', 'update', 'delete'],
  role: ['create', 'update', 'delete'],
  relation: ['create', 'delete'],
  'api-key': ['create', 'read', 'update', 'delete'],
})

/** Belongs to the organization and can read it. */
export const memberRole: Role<DefaultStatements> = /* @__PURE__ */ defaultAccessControl.newRole({})

/** The built-in roles by name. */
export const defaultRoles: {
  readonly owner: Role<DefaultStatements>
  readonly admin: Role<DefaultStatements>
  readonly member: Role<DefaultStatements>
} = { owner: ownerRole, admin: adminRole, member: memberRole }
