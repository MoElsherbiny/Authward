import { describe, expect, it } from 'vitest'
import {
  betterAuthOrganizations,
  clerkOrganizations,
  fromBetterAuth,
  importOrganizations,
  importUsers,
} from '../src'
import { app, betterAuth, everything } from './full-app'

const DAY = 86_400_000

describe('importOrganizations', () => {
  const tables = {
    organizations: [{ id: 'o1', name: 'Acme Inc', metadata: '{"tier":2}' }],
    members: [
      { organizationId: 'o1', userId: 'ada', role: 'admin' },
      { organizationId: 'o1', userId: 'past', role: 'member' },
      { organizationId: 'o1', userId: 'ghost', role: 'member' },
    ],
    invitations: [
      {
        id: 'i1',
        organizationId: 'o1',
        email: 'New@x.com',
        status: 'pending',
        role: 'member',
        teamId: 't1',
        expiresAt: new Date(Date.now() + DAY),
      },
      { organizationId: 'o1', email: 'late@x.com', status: 'pending', expiresAt: '2020-01-01' },
      { organizationId: 'o1', email: 'done@x.com', status: 'accepted' },
    ],
    teams: [{ id: 't1', organizationId: 'o1', name: 'Core' }],
    teamMembers: [
      { teamId: 't1', userId: 'past' },
      { teamId: 't1', userId: 'ghost' },
    ],
    organizationRoles: [{ organizationId: 'o1', role: 'billing' }],
  }

  it('writes organizations, members, teams and open invitations, and lists the rest', async () => {
    // Arrange
    const auth = everything()
    await importUsers(auth, fromBetterAuth(betterAuth))
    const { store } = await auth.$context
    const data = betterAuthOrganizations(tables)

    // Act
    const dry = await importOrganizations(auth, data, { dryRun: true })
    const empty = await store.count('organization')
    const result = await importOrganizations(auth, data)
    const again = await importOrganizations(auth, data)
    const members = await store.findMany<Record<string, unknown>>('member')

    // Assert
    expect(empty).toBe(0)
    expect(dry).toEqual(result)
    expect(result).toMatchObject({
      organizations: 1,
      members: 2,
      invitations: 1,
      teams: 1,
      failed: [],
      withoutOwner: ['o1'],
    })
    expect(result.dropped.map(({ what, which }) => [what, which])).toEqual([
      ['role', 'billing'],
      ['member', 'ghost'],
      ['team-member', 'ghost'],
      ['invitation', 'late@x.com'],
    ])
    expect(members.map((row) => [row.userId, row.role]).sort()).toEqual([
      ['ada', 'owner'],
      ['past', 'member'],
    ])
    expect(await store.findOne('organization', [])).toMatchObject({
      id: 'o1',
      slug: 'acme-inc',
      metadata: { tier: 2 },
    })
    expect(await store.findOne('invitation', [])).toMatchObject({
      email: 'new@x.com',
      teamId: 't1',
    })
    expect(again.organizations).toBe(0)
  })

  it('makes the Clerk user who created an organization its owner', () => {
    // Act
    const { members } = clerkOrganizations({
      organizations: [{ id: 'o1', name: 'Acme', created_by: 'u1' }],
      memberships: [
        { organization: { id: 'o1' }, public_user_data: { user_id: 'u1' }, role: 'org:admin' },
        { organization: { id: 'o1' }, public_user_data: { user_id: 'u2' }, role: 'org:member' },
      ],
    })

    // Assert
    expect(members.map(({ userId, role }) => [userId, role])).toEqual([
      ['u1', 'owner'],
      ['u2', 'member'],
    ])
  })

  it('refuses without the organization plugin', async () => {
    // Act and assert
    await expect(importOrganizations(app(), betterAuthOrganizations(tables))).rejects.toMatchObject(
      {
        code: 'INVALID_OPTIONS',
      },
    )
  })
})
