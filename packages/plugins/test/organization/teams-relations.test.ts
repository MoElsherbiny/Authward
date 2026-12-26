import { describe, expect, it } from 'vitest'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>

describe('organization: teams', () => {
  async function withTeam(options: Parameters<typeof orgAuth>[0] = {}) {
    const setup = orgAuth(options)
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const bob = await setup.join(ada.browser, organizationId, 'Bob')
    const carol = await setup.join(ada.browser, organizationId, 'Carol')
    const team = await ada.browser.json<{ id: string }>('/organization/create-team', {
      body: { organizationId, name: 'Design' },
    })
    return { ...setup, ada, bob, carol, organizationId, teamId: team.data.id }
  }

  it('lets a team lead add members but not other leads', async () => {
    // Arrange
    const { ada, bob, carol, teamId } = await withTeam()
    await ada.browser.json('/organization/add-team-member', {
      body: { teamId, userId: bob.id, role: 'lead' },
    })

    // Act
    const addMember = await bob.browser.json<Json>('/organization/add-team-member', {
      body: { teamId, userId: carol.id },
    })
    const addLead = await bob.browser.json<Json>('/organization/add-team-member', {
      body: { teamId, userId: carol.id, role: 'lead' },
    })
    const byMember = await carol.browser.json<Json>('/organization/update-team', {
      body: { teamId, name: 'Mine' },
    })
    const members = await carol.browser.json<{ items: { userId: string }[] }>(
      `/organization/list-team-members?teamId=${teamId}`,
    )

    // Assert
    expect([addMember.status, addLead.status, byMember.status]).toEqual([200, 403, 403])
    expect(members.data.items.map((m) => m.userId).sort()).toEqual([bob.id, carol.id].sort())
  })

  it('opens a team only for its members, and forgets it when they leave', async () => {
    // Arrange
    const { ada, bob, carol, teamId } = await withTeam()
    await ada.browser.json('/organization/add-team-member', { body: { teamId, userId: bob.id } })

    // Act
    const outsider = await carol.browser.json<Json>('/organization/set-active-team', {
      body: { teamId },
    })
    const insider = await bob.browser.json<Json>('/organization/set-active-team', {
      body: { teamId },
    })
    const left = await bob.browser.json<Json>('/organization/remove-team-member', {
      body: { teamId, userId: bob.id },
    })

    // Assert
    expect([outsider.status, insider.status, left.status]).toEqual([404, 200, 200])
  })

  it('keeps to the team limit and can be turned off', async () => {
    // Arrange
    const limited = await withTeam({ teams: { maxTeams: 1 } })
    const off = orgAuth({ teams: { enabled: false } })
    const dan = await off.person('Dan')
    const offOrg = await off.createOrg(dan.browser, 'Initech')

    // Act
    const second = await limited.ada.browser.json<{ code: string }>('/organization/create-team', {
      body: { organizationId: limited.organizationId, name: 'Two' },
    })
    const disabled = await dan.browser.json<{ code: string }>('/organization/create-team', {
      body: { organizationId: offOrg, name: 'One' },
    })

    // Assert
    expect(second.data.code).toBe('TEAM_LIMIT_REACHED')
    expect(disabled.status).toBe(404)
  })

  it('removes a team with its memberships and renames it for managers', async () => {
    // Arrange
    const { ada, bob, teamId, organizationId } = await withTeam()
    await ada.browser.json('/organization/add-team-member', { body: { teamId, userId: bob.id } })

    // Act
    const renamed = await ada.browser.json<{ name: string }>('/organization/update-team', {
      body: { teamId, name: 'Brand' },
    })
    const removed = await ada.browser.json<Json>('/organization/remove-team', { body: { teamId } })
    const teams = await ada.browser.json<unknown[]>(
      `/organization/list-teams?organizationId=${organizationId}`,
    )

    // Assert
    expect(renamed.data.name).toBe('Brand')
    expect(removed.status).toBe(200)
    expect(teams.data).toHaveLength(0)
  })
})

describe('organization: relations', () => {
  const relations = { document: { viewer: ['editor'], editor: ['owner'] } }

  it('follows implied relations and team subjects', async () => {
    // Arrange
    const setup = orgAuth({ relations })
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const bob = await setup.join(ada.browser, organizationId, 'Bob')
    const carol = await setup.join(ada.browser, organizationId, 'Carol')
    const team = await ada.browser.json<{ id: string }>('/organization/create-team', {
      body: { organizationId, name: 'Design' },
    })
    await ada.browser.json('/organization/add-team-member', {
      body: { teamId: team.data.id, userId: carol.id },
    })
    const tuple = { organizationId, objectType: 'document', objectId: 'doc-1' }
    await setup.auth.api.grantRelation({ body: { ...tuple, relation: 'owner', subjectId: bob.id } })
    await setup.auth.api.grantRelation({
      body: { ...tuple, relation: 'viewer', subjectType: 'team', subjectId: team.data.id },
    })

    // Act
    const check = (browser: typeof bob.browser, relation: string) =>
      browser.json<{ success: boolean }>('/organization/check-relation', {
        body: { ...tuple, relation },
      })
    const results = [
      (await check(bob.browser, 'viewer')).data.success,
      (await check(bob.browser, 'editor')).data.success,
      (await check(carol.browser, 'viewer')).data.success,
      (await check(carol.browser, 'editor')).data.success,
      (await check(ada.browser, 'viewer')).data.success,
    ]

    // Assert
    expect(results).toEqual([true, true, true, false, false])
  })

  it('grants only to members and teams of the same organization, and revokes', async () => {
    // Arrange
    const setup = orgAuth({ relations })
    const ada = await setup.person('Ada')
    const bob = await setup.person('Bob')
    const acme = await setup.createOrg(ada.browser, 'Acme')
    await setup.createOrg(bob.browser, 'Globex')
    const tuple = {
      organizationId: acme,
      objectType: 'document',
      objectId: 'doc-1',
      relation: 'viewer',
    }

    // Act
    const outsider = await setup.auth.api
      .grantRelation({ body: { ...tuple, subjectId: bob.id } })
      .catch((error: { status: number }) => error.status)
    await setup.auth.api.grantRelation({ body: { ...tuple, subjectId: ada.id } })
    const before = await setup.auth.api.checkRelationFor({ body: { ...tuple, userId: ada.id } })
    await setup.auth.api.revokeRelation({ body: { ...tuple, subjectId: ada.id } })
    const after = await setup.auth.api.checkRelationFor({ body: { ...tuple, userId: ada.id } })
    const listed = await setup.auth.api.listRelations({ query: { organizationId: acme } })

    // Assert
    expect(outsider).toBe(404)
    expect([before.success, after.success]).toEqual([true, false])
    expect(listed).toHaveLength(0)
  })

  it('keeps the server-only relation routes off the network', async () => {
    // Arrange
    const setup = orgAuth({ relations })
    const ada = await setup.person('Ada')

    // Act
    const response = await ada.browser.call('/organization/relation/grant', { body: {} })

    // Assert
    expect(response.status).toBe(404)
  })
})
