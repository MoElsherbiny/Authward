import { expect, it } from 'vitest'
import { organization } from '../../src'
import { Browser, PASSWORD, pluginAuth } from '../fixtures/harness'

type Answer = { session: { activeOrganizationId?: string | null } }

it('tells in getSession which organization is open', async () => {
  const { auth } = pluginAuth([organization()])
  const ada = new Browser(auth)
  await ada.call('/sign-up/email', {
    body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
  })
  const open = async () =>
    (await ada.json<Answer>('/get-session')).data.session.activeOrganizationId
  const before = await open()
  const { data } = await ada.json<{ organization: { id: string } }>('/organization/create', {
    body: { name: 'Acme', slug: 'acme' },
  })
  await ada.call('/organization/set-active', { body: { organizationId: data.organization.id } })
  const during = await open()
  await ada.call('/organization/set-active', { body: { organizationId: null } })

  expect([before, during, await open()]).toEqual([null, data.organization.id, null])
  expect((await new Browser(auth).json('/get-session')).data).toBeNull()
})
