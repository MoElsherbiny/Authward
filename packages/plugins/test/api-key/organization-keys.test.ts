import { describe, expect, it } from 'vitest'
import { defaultRoles } from '../../src/access/defaults'
import { admin, apiKey, organization } from '../../src/index'
import { Browser, PASSWORD, pluginAuth } from '../fixtures/harness'

type Code = { code: string }
type Made = { key: string; apiKey: { id: string } }
type Options = Parameters<typeof apiKey>[0]

const eq = (field: string, value: unknown) => [{ field, value }]

describe('organization keys', () => {
  async function acme(options: Options = {}) {
    const { auth, events } = pluginAuth([
      organization({ roles: { ...defaultRoles } }),
      apiKey(options),
      admin(),
    ])
    const { store } = await auth.$context
    const person = async (name: string) => {
      const browser = new Browser(auth)
      const email = `${name}@example.com`
      const up = await browser.json<{ user: { id: string } }>('/sign-up/email', {
        body: { name, email, password: PASSWORD },
      })
      return { browser, id: up.data.user.id }
    }
    const ada = await person('ada')
    const org = await ada.browser.json<{ organization: { id: string } }>('/organization/create', {
      body: { name: 'Acme', slug: 'acme' },
    })
    const organizationId = org.data.organization.id
    const join = async (name: string, role: string) => {
      const joined = await person(name)
      await auth.api.addMember({ body: { organizationId, userId: joined.id, role } })
      return joined
    }
    const create = (browser: Browser, body: object = {}) =>
      browser.json<Made & Code>('/api-key/create', {
        body: { name: 'Deploy', organizationId, ...body },
      })
    const verify = (key: string, permissions?: Record<string, string[]>) =>
      auth.api.verifyApiKey({ body: { key, ...(permissions ? { permissions } : {}) } })
    return { auth, events, store, ada, organizationId, join, create, verify, person }
  }

  it('belong to the organization: they outlive their maker and go with it', async () => {
    // Arrange
    const { ada, create, join, organizationId, verify } = await acme()
    const bob = await join('bob', 'admin')
    const made = await create(bob.browser)

    // Act
    await ada.browser.json('/organization/remove-member', {
      body: { organizationId, memberIdOrEmail: 'bob@example.com' },
    })
    const afterLeaving = await verify(made.data.key)
    await ada.browser.json('/organization/delete', { body: { organizationId } })
    const afterDeletion = await verify(made.data.key)

    // Assert
    expect(made.data.apiKey).toMatchObject({ userId: null, organizationId, createdBy: bob.id })
    expect([afterLeaving.valid, afterDeletion.valid]).toEqual([true, false])
  })

  it('are managed by role, and look missing from outside', async () => {
    // Arrange
    const { ada, create, join, organizationId, person } = await acme()
    const made = await create(ada.browser)
    const bob = await join('bob', 'member')
    const admins = await join('dan', 'admin')
    const eve = await person('eve')
    const { id: keyId } = made.data.apiKey
    const list = `/api-key/list?organizationId=${organizationId}`
    const get = `/api-key/get?keyId=${keyId}`

    // Act
    const byMember = await create(bob.browser)
    const listedByMember = await bob.browser.json<Code>(list)
    const listedByAdmin = await admins.browser.json<{ apiKeys: { id: string }[] }>(list)
    const outside = await eve.browser.json<Code>(get)
    const outsideDelete = await eve.browser.json<Code>('/api-key/delete', { body: { keyId } })
    const deleted = await admins.browser.json('/api-key/delete', { body: { keyId } })

    // Assert
    expect(byMember.data.code).toBe('PERMISSION_DENIED')
    expect(listedByMember.data.code).toBe('PERMISSION_DENIED')
    expect(listedByAdmin.data.apiKeys.map(({ id }) => id)).toEqual([keyId])
    expect([outside.data.code, outsideDelete.data.code]).toEqual(Array(2).fill('API_KEY_NOT_FOUND'))
    expect(deleted.status).toBe(200)
  })

  it('get and keep only what their owner may do', async () => {
    // Arrange
    let organizationId = ''
    const setup = await acme({
      grantablePermissions: ({ role }) => ({
        project: role === 'owner' ? ['read', 'delete'] : ['read'],
      }),
      authorize: async ({ user, key, roleIn }) => {
        if (!user) return key.permissions
        const role = await roleIn(organizationId)
        if (!role) return null
        return { project: role === 'member' ? ['read'] : ['read', 'delete'] }
      },
    })
    organizationId = setup.organizationId
    const { auth, create, join, store, verify } = setup
    const bob = await join('bob', 'admin')
    const tooMuch = await create(bob.browser, { permissions: { project: ['delete'] } })
    const permissions = { project: ['read', 'delete'] }
    const own = (await auth.api.issueApiKey({
      body: { userId: bob.id, name: 'own', permissions },
    })) as { key: string }
    const wanted = { project: ['delete'] }

    // Act
    const asAdmin = await verify(own.key, wanted)
    await store.update('member', eq('userId', bob.id), { role: 'member' })
    const asMember = [await verify(own.key, wanted), await verify(own.key, { project: ['read'] })]
    await store.deleteMany('member', eq('userId', bob.id))
    const outside = await verify(own.key)

    // Assert
    expect(tooMuch.data.code).toBe('API_KEY_PERMISSION_NOT_GRANTABLE')
    expect([asAdmin, ...asMember, outside].map(({ valid }) => valid)).toEqual([
      true,
      false,
      true,
      false,
    ])
  })
})
