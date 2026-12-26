import { afterEach, expect, it } from 'vitest'
import { createApp, h, ref } from 'vue'
import { AuthUIProvider, OrganizationMembers } from '../src'
import { byLabel, fakeClient, flush, type } from './render'

afterEach(() => {
  document.body.replaceChildren()
})

it('manages the organization that is open now, and keeps typed text while nothing changed', async () => {
  // Arrange
  const client = fakeClient()
  const organizationId = ref('org_acme')
  const redraw = ref(0)
  const root = document.createElement('div')
  document.body.append(root)
  const screen = () =>
    h(OrganizationMembers, {
      organizationId: organizationId.value,
      roles: ['member', 'admin'].slice(redraw.value * 0),
    })
  createApp({ render: () => h(AuthUIProvider, { client }, screen) }).mount(root)
  await flush()
  await type(byLabel(root, 'Email'), 'half-typed')
  // Act
  redraw.value += 1
  await flush()
  const kept = byLabel(root, 'Email')?.value
  organizationId.value = 'org_beta'
  await flush()
  // Assert
  const lists = client.requests.filter((r) => r.path === '/organization/list-members')
  expect(kept).toBe('half-typed')
  expect(lists.map((r) => r.query?.organizationId)).toEqual(['org_acme', 'org_beta'])
  expect(byLabel(root, 'Email')?.value).toBe('')
})
