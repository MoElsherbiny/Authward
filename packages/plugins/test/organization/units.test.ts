import { describe, expect, it } from 'vitest'
import {
  createAccessControl,
  hasPermission,
  parseRoles,
  permissionPairs,
} from '../../src/access/access'
import { defaultRoles } from '../../src/access/defaults'
import { invitationEmail } from '../../src/organization/email'
import { checkRanges, ipBytes, ipInRange, isIpRange } from '../../src/organization/ip-range'
import { relationsGranting } from '../../src/organization/relations'
import { resolveOrganization } from '../../src/organization/service'

describe('access control', () => {
  const ac = createAccessControl({ project: ['read', 'write'], billing: ['view'] })

  it('makes roles that allow exactly what they grant', () => {
    // Arrange
    const editor = ac.newRole({ project: ['read', 'write'] })

    // Act
    const results = [
      editor.authorize('project:write'),
      editor.authorize({ project: ['read', 'write'] }),
      editor.authorize({ project: ['read'], billing: ['view'] }),
      editor.authorize({}),
    ]

    // Assert
    expect(results).toEqual([true, true, false, false])
  })

  it('refuses grants for unknown resources, unknown actions and inherited names', () => {
    // Arrange
    const grants: Record<string, string[]>[] = [
      { rocket: ['launch'] },
      { project: ['delete'] },
      { toString: ['call'] },
    ]

    // Act
    const errors = grants.map((grant) => {
      try {
        ac.newRole(grant as never)
        return null
      } catch (error) {
        return (error as { code: string }).code
      }
    })

    // Assert
    expect(errors).toEqual(['INVALID_OPTIONS', 'INVALID_OPTIONS', 'INVALID_OPTIONS'])
  })

  it('reads roles stored as a list and checks any of them', () => {
    // Arrange
    const roles = ' member, admin ,admin,'

    // Act
    const parsed = parseRoles(roles)
    const allowed = hasPermission({ roles, permission: 'member:delete', roleMap: defaultRoles })
    const unknownRole = hasPermission({
      roles: 'constructor',
      permission: 'member:delete',
      roleMap: defaultRoles,
    })
    const empty = hasPermission({ roles: 'owner', permission: {}, roleMap: defaultRoles })

    // Assert
    expect(parsed).toEqual(['member', 'admin'])
    expect([allowed, unknownRole, empty]).toEqual([true, false, false])
    expect(permissionPairs('a:b')).toEqual([['a', 'b']])
    expect(permissionPairs('nocolon' as never)).toEqual([['', '']])
    expect(
      hasPermission({ roles: 'owner', permission: 'nocolon' as never, roleMap: defaultRoles }),
    ).toBe(false)
  })
})

describe('IP ranges', () => {
  it.each([
    ['10.1.2.3', '10.0.0.0/8', true],
    ['11.0.0.1', '10.0.0.0/8', false],
    ['::ffff:10.0.0.1', '10.0.0.0/8', true],
    ['2001:db8::1', '2001:db8::/32', true],
    ['2001:db9::1', '2001:db8::/32', false],
    ['192.168.1.1', '192.168.1.1', true],
    ['10.0.0.1', '2001:db8::/32', false],
  ])('%s in %s is %s', (ip, range, expected) => {
    // Act
    const inside = ipInRange(ip, range)

    // Assert
    expect(inside).toBe(expected)
  })

  it('rejects malformed addresses and ranges', () => {
    // Act
    const parsed = ['1.2.3', '1.2.3.256', 'g::1', '1::2::3', '1:2:3:4:5:6:7:8:9'].map(ipBytes)
    const ranges = ['10.0.0.0/33', '10.0.0.0/x', '::/129'].map(isIpRange)

    // Assert
    expect(parsed).toEqual([null, null, null, null, null])
    expect(ranges).toEqual([false, false, false])
    expect(() => checkRanges(['10.0.0.0/8', 'nope'])).toThrow()
    expect(ipInRange('not-ip', '10.0.0.0/8')).toBe(false)
  })
})

describe('invitation email', () => {
  it('escapes every value in the HTML part', () => {
    // Arrange
    const data = {
      id: 'i1',
      email: 'bob@example.com',
      role: 'member',
      organization: { name: '<script>alert(1)</script>' } as never,
      inviter: { name: '', email: 'ada@example.com' },
      url: 'https://app.test/accept?invitationId=i1&x="y"',
      expiresAt: new Date(Date.now() + 86_400_000),
    }

    // Act
    const email = invitationEmail(data, { appName: 'Acme' })

    // Assert
    expect(email.html).not.toContain('<script>')
    expect(email.html).toContain('&lt;script&gt;')
    expect(email.html).toContain('&quot;y&quot;')
    expect(email.subject).toBe(
      'ada@example.com invited you to join <script>alert(1)</script> on Acme',
    )
    expect(email.text).toContain('expires in 1 day.')
  })
})

describe('relations and options', () => {
  it('collects every relation that implies the one asked for', () => {
    // Arrange
    const rules = {
      doc: { viewer: ['commenter'], commenter: ['editor'], editor: ['owner', 'viewer'] },
    }

    // Act
    const granting = relationsGranting(rules, 'doc', 'viewer')

    // Assert
    expect([...granting].sort()).toEqual(['commenter', 'editor', 'owner', 'viewer'])
    expect([...relationsGranting(rules, 'folder', 'viewer')]).toEqual(['viewer'])
  })

  it('rejects a creator or auto-join role that does not exist', () => {
    // Act
    const creator = () => resolveOrganization({ creatorRole: 'boss' })
    const autoJoin = () => resolveOrganization({ autoJoinRole: 'guest' })

    // Assert
    expect(creator).toThrow(/boss/)
    expect(() => resolveOrganization({ roles: { 'admin,owner': defaultRoles.member } })).toThrow(
      /letters/,
    )
    expect(() => createAccessControl({ 'a:b': ['x'] })).toThrow(/letters/)
    expect(autoJoin).toThrow(/guest/)
  })
})
