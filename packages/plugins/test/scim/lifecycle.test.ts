import { describe, expect, it } from 'vitest'
import { defaultRoles } from '../../src/access/defaults'
import { PATCH_URN, scimAuth } from '../fixtures/scim'

type App = Awaited<ReturnType<typeof acme>>
const JOHN = 'john.smith@acme.com'
const eq = (field: string, value: unknown) => [{ field, value }]

async function acme(...options: Parameters<typeof scimAuth>) {
  const setup = scimAuth(...options)
  const made = await setup.setUp()
  const { store } = await setup.auth.$context
  const post = (email: string, extra = {}) =>
    setup.call(made.token, '/Users', 'POST', setup.oktaUser(email, extra))
  const active = (id: string, value: unknown) =>
    setup.call(made.token, `/Users/${id}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [{ op: 'replace', path: 'active', value }],
    })
  const isMember = async (userId: string) =>
    (await store.count('member', [
      ...eq('userId', userId),
      ...eq('organizationId', made.organizationId),
    ])) === 1
  return { ...setup, ...made, store, post, active, isMember }
}

const remove = (app: App, id: string) => app.call(app.token, `/Users/${id}`, 'DELETE')

describe('scim: people who left', () => {
  it('keeps a leaver blocked when their userName goes to a new hire', async () => {
    // Arrange
    const app = await acme()
    const john = await app.person(JOHN)
    await app.post(JOHN, { userName: 'jsmith' })
    await remove(app, john.id)

    // Act
    const jane = await app.post('jane.smith@acme.com', { userName: 'jsmith' })
    const signIn = await app.passwordSignIn(JOHN)

    // Assert
    expect(jane.status).toBe(201)
    expect(jane.data.id).not.toBe(john.id)
    expect(signIn.data).toMatchObject({ code: 'SIGN_IN_BLOCKED' })
  })

  it('removes the old password when the address comes back as someone else', async () => {
    // Arrange
    const app = await acme()
    const john = await app.person(JOHN)
    await app.post(JOHN, { externalId: 'hr-1' })
    await remove(app, john.id)

    // Act
    const next = await app.post(JOHN, { externalId: 'hr-2' })
    const signIn = await app.passwordSignIn(JOHN)

    // Assert
    expect(next.data.id).toBe(john.id)
    expect(signIn.status).toBe(401)
    expect(app.events.some((event) => event.type === 'user.credentials-removed')).toBe(true)
  })

  it('lets the same person back in with what they had, under any userName', async () => {
    // Arrange
    const app = await acme()
    const john = await app.person(JOHN)
    await app.post(JOHN, { externalId: 'hr-1', userName: 'john' })
    await remove(app, john.id)

    // Act
    const back = await app.post(JOHN, { externalId: 'hr-1', userName: 'john.smith' })
    const signIn = await app.passwordSignIn(JOHN)
    const read = await app.call(app.token, `/Users/${john.id}`)
    const list = await app.call(app.token, '/Users')

    // Assert
    expect([back.status, signIn.status, read.status]).toEqual([201, 200, 200])
    expect(read.data.userName).toBe('john.smith')
    expect(list.data.totalResults).toBe(1)
    expect(await app.isMember(john.id)).toBe(true)
  })

  it('removes every way in at once with revokeCredentialsOnRemove', async () => {
    // Arrange
    const app = await acme({ revokeCredentialsOnRemove: true })
    const john = await app.person(JOHN)
    await app.post(JOHN)

    // Act
    await remove(app, john.id)

    // Assert
    expect(await app.store.count('account', eq('userId', john.id))).toBe(0)
  })
})

describe('scim: whether a user is on', () => {
  it('keeps a deactivated user off when a PUT leaves active out, and refuses null', async () => {
    // Arrange
    const app = await acme()
    const john = await app.person(JOHN)
    await app.post(JOHN)
    await app.active(john.id, false)
    const { active: _active, ...body } = app.oktaUser(JOHN)

    // Act
    const put = await app.call(app.token, `/Users/${john.id}`, 'PUT', body)
    const nothing = await app.active(john.id, null)
    const signIn = await app.passwordSignIn(JOHN)

    // Assert
    expect([put.status, put.data.active]).toEqual([200, false])
    expect(nothing.status).toBe(400)
    expect(signIn.status).toBe(403)
  })
})

describe('scim: an account that left the domain', () => {
  it('lets the directory end the membership only', async () => {
    // Arrange
    const app = await acme({ allowEmailChange: true })
    const john = await app.person(JOHN)
    await app.post(JOHN)
    await app.store.update('user', eq('id', john.id), { email: 'john@gmail.com' })

    // Act
    const pulled = await app.call(app.token, `/Users/${john.id}`, 'PUT', app.oktaUser(JOHN))
    const off = await app.active(john.id, false)
    const signIn = await app.passwordSignIn('john@gmail.com')

    // Assert
    expect([pulled.status, off.status, signIn.status]).toEqual([200, 200, 200])
    expect(pulled.data).not.toHaveProperty('emails')
    const user = await app.store.findOne<{ email: string }>('user', eq('id', john.id))
    expect(user?.email).toBe('john@gmail.com')
    expect(await app.isMember(john.id)).toBe(false)
    expect(app.events.some((event) => event.type === 'scim.user-detached')).toBe(true)
  })

  it('unblocks people when the domain is given up, but not into the organization', async () => {
    // Arrange
    const app = await acme()
    const john = await app.person(JOHN)
    await app.post(JOHN)
    await app.active(john.id, false)
    const { organizationId } = app

    // Act
    await app.auth.api.deleteSsoDomain({ body: { organizationId, domain: 'acme.com' } })
    const signIn = await app.passwordSignIn(JOHN)

    // Assert
    expect(signIn.status).toBe(200)
    expect(await app.isMember(john.id)).toBe(false)
  })
})

describe('scim: the configured owner role', () => {
  it('protects it whatever it is called', async () => {
    // Arrange
    const roles = { ...defaultRoles, founder: defaultRoles.owner }
    const app = await acme({ groupRoles: { Staff: 'member' } }, { roles, creatorRole: 'founder' })
    const { owner } = app
    await app.post('owner@acme.com')
    const role = async () =>
      (await app.store.findOne<{ role: string }>('member', eq('userId', owner.id)))?.role

    // Act
    await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Staff',
      members: [{ value: owner.id }],
    })
    const afterGroup = await role()
    await remove(app, owner.id)
    const mapped = scimAuth(
      { groupRoles: { Bosses: 'founder' } },
      { roles, creatorRole: 'founder' },
    )

    // Assert
    expect([afterGroup, await role()]).toEqual(['founder', 'founder'])
    await expect(mapped.auth.$context).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
  })
})

describe('scim: large groups', () => {
  it('adds one person without checking everyone who is already in', async () => {
    // Arrange
    const app = await acme()
    const ids: string[] = []
    for (const name of ['a.a', 'b.b', 'c.c'])
      ids.push(String((await app.post(`${name}@acme.com`)).data.id))
    const [first, second, third] = ids
    const made = await app.call(app.token, '/Groups', 'POST', {
      displayName: 'Everyone',
      members: [{ value: first }, { value: second }],
    })
    // An odd row must not make every later change fail.
    await app.store.updateMany('scimUser', eq('userId', first), { removed: true })

    // Act
    const patched = await app.call(app.token, `/Groups/${String(made.data.id)}`, 'PATCH', {
      schemas: [PATCH_URN],
      Operations: [{ op: 'add', path: 'members', value: [{ value: third }] }],
    })
    const listed = await app.call(app.token, '/Groups')

    // Assert
    expect(patched.status).toBe(200)
    const [group] = listed.data.Resources as { members: { value: string }[] }[]
    expect(group?.members.map(({ value }) => value).sort()).toEqual([...ids].sort())
  })
})

describe('deleting an organization', () => {
  it('stops its directory, connections and domains on a database without cascades', async () => {
    // Arrange
    const app = await acme()
    const { auth, call, connect, organizationId, owner, signInAs, store, token } = app
    await connect(organizationId, 'acme')
    await signInAs({ sub: 'ada', email: 'ada@acme.com' })
    const john = await app.person(JOHN)
    await app.post(JOHN)
    await app.active(john.id, false)

    // Act
    const deleted = await owner.browser.json('/organization/delete', { body: { organizationId } })

    // Assert
    expect(deleted.status).toBe(200)
    expect((await call(token, '/Users')).status).toBe(401)
    expect((await app.passwordSignIn(JOHN)).status).toBe(200)
    for (const model of ['ssoDomain', 'ssoConnection', 'ssoSession', 'scimUser', 'member'])
      expect([model, await store.count(model)]).toEqual([model, 0])
    expect(await store.count('account', [{ field: 'providerId', value: 'credential' }])).toBe(
      await store.count('account'),
    )
    const next = await app.organizationOf('Again', 'boss@other.com')
    const body = { organizationId: next.organizationId, domain: 'acme.com' }
    const { record } = await auth.api.createSsoDomain({ body })
    app.txt.set(record.name, [record.value])
    expect((await auth.api.verifySsoDomain({ body })).verifiedAt).not.toBeNull()
  })
})
