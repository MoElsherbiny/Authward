import { describe, expect, it } from 'vitest'
import { PATCH_URN, scimAuth } from '../fixtures/scim'

const GROUP_URN = 'urn:ietf:params:scim:schemas:core:2.0:Group'
type Member = { value: string }

/** Acme with two directory users and a token. */
async function acme(options: Parameters<typeof scimAuth>[0] = {}) {
  const app = scimAuth({ groupRoles: { 'Acme Admins': 'admin', Billing: 'billing' }, ...options })
  const setUp = await app.setUp()
  const ada = await app.call(setUp.token, '/Users', 'POST', app.oktaUser('ada.lovelace@acme.com'))
  const grace = await app.call(setUp.token, '/Users', 'POST', app.oktaUser('grace.hopper@acme.com'))
  return { ...app, ...setUp, ada: String(ada.data.id), grace: String(grace.data.id) }
}

async function roleOf(app: Awaited<ReturnType<typeof acme>>, userId: string) {
  return (await app.members(app.organizationId)).find((m) => m.userId === userId)?.role
}

describe('scim groups', () => {
  it('creates a group and gives its members the mapped role', async () => {
    // Arrange
    const app = await acme()

    // Act
    const created = await app.call(app.token, '/Groups', 'POST', {
      schemas: [GROUP_URN],
      displayName: 'Acme Admins',
      members: [{ value: app.ada }],
    })

    // Assert
    expect(created.status).toBe(201)
    expect(created.headers.get('location')).toContain(`/scim/v2/Groups/${String(created.data.id)}`)
    expect((created.data.members as Member[]).map((m) => m.value)).toEqual([app.ada])
    expect(await roleOf(app, app.ada)).toBe('admin')
    expect(await roleOf(app, app.grace)).toBe('member')
  })

  it('follows Entra and Okta patches: add, remove by filter, rename, and remove all', async () => {
    // Arrange
    const app = await acme()
    const made = await app.call(app.token, '/Groups', 'POST', { displayName: 'Billing' })
    const id = String(made.data.id)
    const patch = (Operations: unknown[]) =>
      app.call(app.token, `/Groups/${id}`, 'PATCH', { schemas: [PATCH_URN], Operations })

    // Act
    await patch([{ op: 'Add', path: 'members', value: [{ value: app.ada }, { value: app.grace }] }])
    const billed = [await roleOf(app, app.ada), await roleOf(app, app.grace)]
    await patch([{ op: 'remove', path: `members[value eq "${app.grace}"]` }])
    const afterRemove = await roleOf(app, app.grace)
    await patch([{ op: 'replace', value: { id, displayName: 'Acme Admins' } }])
    const renamed = await roleOf(app, app.ada)
    await patch([{ op: 'remove', path: 'members' }])

    // Assert
    expect(billed).toEqual(['billing', 'billing'])
    expect(afterRemove).toBe('member')
    expect(renamed).toBe('admin')
    expect(await roleOf(app, app.ada)).toBe('member')
    const read = await app.call(app.token, `/Groups/${id}`)
    expect(read.data).toMatchObject({ displayName: 'Acme Admins', members: [] })
  })

  it('gives the role listed first to someone in two mapped groups', async () => {
    // Arrange
    const app = await acme()

    // Act
    await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Billing',
      members: [{ value: app.ada }],
    })
    await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Acme Admins',
      members: [{ value: app.ada }],
    })

    // Assert
    expect(await roleOf(app, app.ada)).toBe('admin')
  })

  it('replaces, lists, filters and deletes groups, and roles fall back on delete', async () => {
    // Arrange
    const app = await acme()
    const made = await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Acme Admins',
      externalId: 'okta-g1',
      members: [{ value: app.ada }],
    })
    const id = String(made.data.id)

    // Act
    const replaced = await app.call(app.token, `/Groups/${id}`, 'PUT', {
      displayName: 'Acme Admins',
      members: [{ value: app.grace }],
    })
    const lean = await app.call(app.token, '/Groups?excludedAttributes=members')
    const found = await app.call(
      app.token,
      `/Groups?filter=${encodeURIComponent('displayName eq "Acme Admins"')}`,
    )
    const roles = [await roleOf(app, app.ada), await roleOf(app, app.grace)]
    const removed = await app.call(app.token, `/Groups/${id}`, 'DELETE')

    // Assert
    expect((replaced.data.members as Member[]).map((m) => m.value)).toEqual([app.grace])
    expect(roles).toEqual(['member', 'admin'])
    expect((lean.data.Resources as Record<string, unknown>[])[0]).not.toHaveProperty('members')
    expect(found.data.totalResults).toBe(1)
    expect(removed.status).toBe(204)
    expect(await roleOf(app, app.grace)).toBe('member')
    expect((await app.call(app.token, `/Groups/${id}`)).status).toBe(404)
  })

  it('leaves roles alone when groupRoles is not set', async () => {
    // Arrange
    const app = await acme({ groupRoles: {} })

    // Act
    await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Acme Admins',
      members: [{ value: app.ada }],
    })

    // Assert
    expect(await roleOf(app, app.ada)).toBe('member')
  })
})

describe('scim group safety', () => {
  it("never shows or changes another organization's group, or adds its users", async () => {
    // Arrange
    const app = await acme()
    const made = await app.call(app.token, '/Groups', 'POST', { displayName: 'Acme Admins' })
    const rival = await app.organizationOf('Rival', 'boss@rival.com')
    await app.verifyDomain(rival.organizationId, 'rival.com')
    const rivalToken = (await app.tokenFor(rival.organizationId)).token
    const id = String(made.data.id)

    // Act
    const read = await app.call(rivalToken, `/Groups/${id}`)
    const removed = await app.call(rivalToken, `/Groups/${id}`, 'DELETE')
    const listed = await app.call(rivalToken, '/Groups')
    const poach = await app.call(rivalToken, '/Groups', 'POST', {
      displayName: 'Acme Admins',
      members: [{ value: app.ada }],
    })

    // Assert
    expect([read.status, removed.status]).toEqual([404, 404])
    expect(listed.data.totalResults).toBe(0)
    expect(poach.status).toBe(400)
    expect(await roleOf(app, app.ada)).toBe('member')
  })

  it('never makes or changes an owner, and refuses owner mappings', async () => {
    // Arrange
    const app = await acme()
    await app.call(app.token, '/Users', 'POST', app.oktaUser('owner@acme.com'))

    // Act
    await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Billing',
      members: [{ value: app.owner.id }],
    })

    // Assert
    expect(await roleOf(app, app.owner.id)).toBe('owner')
    const mapped = scimAuth({ groupRoles: { Bosses: 'owner' } })
    await expect(mapped.auth.$context).rejects.toThrow(/scim:/)
  })

  it('refuses duplicate names, nameless groups, unknown members and bad patches', async () => {
    // Arrange
    const app = await acme()
    const made = await app.call(app.token, '/Groups', 'POST', { displayName: 'Billing' })
    const id = String(made.data.id)

    // Act
    const twice = await app.call(app.token, '/Groups', 'POST', { displayName: 'Billing' })
    const nameless = await app.call(app.token, '/Groups', 'POST', { members: [] })
    const stranger = await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Other',
      members: [{ value: 'not-a-user' }],
    })
    const badPath = await app.call(app.token, `/Groups/${id}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [{ op: 'remove', path: 'displayName' }],
    })
    const filter = await app.call(app.token, `/Groups?filter=${encodeURIComponent('members pr')}`)

    // Assert
    expect(twice.status).toBe(409)
    expect([nameless.status, stranger.status, badPath.status, filter.status]).toEqual([
      400, 400, 400, 400,
    ])
  })

  it('takes a deleted user out of every group', async () => {
    // Arrange
    const app = await acme()
    const made = await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Billing',
      members: [{ value: app.ada }, { value: app.grace }],
    })

    // Act
    await app.call(app.token, `/Users/${app.ada}`, 'DELETE')
    const read = await app.call(app.token, `/Groups/${String(made.data.id)}`)

    // Assert
    expect((read.data.members as Member[]).map((m) => m.value)).toEqual([app.grace])
  })
})
