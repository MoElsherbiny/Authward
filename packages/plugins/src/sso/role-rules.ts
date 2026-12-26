/** Gives a role to people in one of the identity provider's groups. */
export interface RoleRule {
  readonly group: string
  readonly role: string
}

/**
 * Group to role, as a list checked in order, or as an object such as `{ Admins: 'admin' }`.
 * Use the list when the order matters and a group's name is a number, which objects reorder.
 */
export type RoleMappingInput = readonly RoleRule[] | Readonly<Record<string, string>>

/**
 * The rules of a mapping, in order. They are stored as a list, because some databases sort
 * the keys of a stored object, and then the wrong group would win.
 */
export function roleRules(mapping: RoleMappingInput): RoleRule[] {
  if (Array.isArray(mapping))
    return (mapping as readonly RoleRule[]).map(({ group, role }) => ({ group, role }))
  return Object.entries(mapping).map(([group, role]) => ({ group, role: String(role) }))
}
