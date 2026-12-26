import { describe, expect, it } from 'vitest'
import {
  adminRole,
  createAccessControl,
  defaultAccessControl,
  defaultRoles,
  defaultStatements,
  hasPermission,
  memberRole,
  ownerRole,
  parseRoles,
} from '../src/index'

describe('access control security', () => {
  it('ignores prototype keys on resource lookups', () => {
    // Arrange
    const ac = createAccessControl({ project: ['read'] })
    const viewer = ac.newRole({ project: ['read'] })

    // Act & Assert
    expect(viewer.authorize('constructor:call' as never)).toBe(false)
    expect(viewer.authorize('__proto__:toString' as never)).toBe(false)
    expect(viewer.authorize('toString:valueOf' as never)).toBe(false)
    expect(
      hasPermission({
        roles: 'owner',
        permission: 'constructor:assign' as never,
        roleMap: defaultRoles,
      }),
    ).toBe(false)
    expect(
      hasPermission({
        roles: '__proto__',
        permission: 'organization:delete',
        roleMap: defaultRoles,
      }),
    ).toBe(false)
  })

  it('clones grants in newRole so caller mutations cannot alter role permissions', () => {
    // Arrange
    const ac = createAccessControl({ project: ['read', 'delete'], billing: ['view'] })
    const actions = ['read']
    const grants: Record<string, string[]> = { project: actions }
    const role = ac.newRole(grants as never)

    // Act
    actions.push('delete')
    grants.billing = ['view']

    // Assert
    expect(role.authorize('project:read')).toBe(true)
    expect(role.authorize('project:delete')).toBe(false)
    expect(role.authorize('billing:view')).toBe(false)
  })

  it('re-exports the full access control surface from the package root', () => {
    // Assert
    expect(createAccessControl).toBeTypeOf('function')
    expect(hasPermission).toBeTypeOf('function')
    expect(parseRoles('a,b')).toEqual(['a', 'b'])
    expect(defaultAccessControl.statements).toEqual(defaultStatements)
    expect(defaultRoles).toEqual({ owner: ownerRole, admin: adminRole, member: memberRole })
  })
})
