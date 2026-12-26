import { describe, expect, it } from 'vitest'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>
type Code = { code: string }
type Items<T> = { items: T[]; total: number }

const eq = (field: string, value: unknown) => [{ field, value }]

async function acme(options: Parameters<typeof orgAuth>[0] = {}) {
  const setup = orgAuth(options)
  const ada = await setup.person('Ada')
  const organizationId = await setup.createOrg(ada.browser, 'Acme')
  const { store } = await setup.auth.$context
  const invite = (browser: typeof ada.browser, email: string, role: string) =>
    browser.json<{ id: string } & Code>('/organization/invite-member', {
      body: { organizationId, email, role },
    })
  const createRole = (role: string, permission: Json) =>
    ada.browser.json('/organization/create-role', { body: { organizationId, role, permission } })
  return { ...setup, ada, organizationId, store, invite, createRole }
}

describe('organization: lists', () => {
  it('pages members, and finds them by name, email or one of their roles', async () => {
    // Arrange
    const { ada, organizationId, join, createRole, store } = await acme()
    await createRole('support', {})
    const names = ['Bob', 'Carol', 'Dan']
    for (const name of names) await join(ada.browser, organizationId, name)
    const dan = await store.findOne<{ id: string }>('user', eq('name', 'Dan'))
    await store.update('member', eq('userId', dan?.id), { role: 'admin,support' })
    const list = async (query: string) => {
      type Item = { user: { name: string } }
      const path = `/organization/list-members?organizationId=${organizationId}&${query}`
      const { data } = await ada.browser.json<Items<Item>>(path)
      return { total: data.total, names: data.items.map((item) => item.user.name) }
    }

    // Act & Assert
    expect(await list('limit=2')).toEqual({ total: 4, names: ['Ada', 'Bob'] })
    expect(await list('limit=2&offset=2')).toEqual({ total: 4, names: ['Carol', 'Dan'] })
    expect(await list('search=CAR')).toEqual({ total: 1, names: ['Carol'] })
    expect(await list('search=example.com&limit=1&offset=1')).toEqual({ total: 4, names: ['Bob'] })
    expect(await list('role=admin')).toEqual({ total: 1, names: ['Dan'] })
    expect(await list('role=adm')).toEqual({ total: 0, names: [] })
  })

  it('pages invitations and filters them by state', async () => {
    // Arrange
    const { ada, organizationId, invite } = await acme()
    const first = await invite(ada.browser, 'a@example.com', 'member')
    for (const name of ['b', 'c']) await invite(ada.browser, `${name}@example.com`, 'member')
    await ada.browser.json('/organization/cancel-invitation', {
      body: { invitationId: first.data.id },
    })
    const list = async (query: string) => {
      const path = `/organization/list-invitations?organizationId=${organizationId}&${query}`
      return (await ada.browser.json<Items<{ email: string }>>(path)).data
    }

    // Act
    const pending = await list('status=pending&limit=1')
    const canceled = await list('status=canceled')

    // Assert
    expect([pending.items.length, pending.total]).toEqual([1, 2])
    expect(canceled.items.map((item) => item.email)).toEqual(['a@example.com'])
  })
})
