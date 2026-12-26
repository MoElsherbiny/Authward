import { afterEach, expect, it } from 'vitest'
import { ui } from './lib'
import { byLabel, fakeClient, flush, render, type } from './render'

afterEach(() => {
  document.body.replaceChildren()
})

it('manages the organization that is open now, and keeps typed text while nothing changed', async () => {
  // Arrange
  const client = fakeClient()
  const inputs = { organizationId: 'org_acme', roles: ['member', 'admin'] }
  const { container, setInput } = await render(ui.OrganizationMembers, inputs, { client })
  await type(byLabel(container, 'Email'), 'half-typed')
  // Act
  setInput('roles', ['member', 'admin'])
  await flush()
  const kept = byLabel(container, 'Email')?.value
  setInput('organizationId', 'org_beta')
  await flush()
  // Assert
  const lists = client.requests.filter((r) => r.path === '/organization/list-members')
  expect(kept).toBe('half-typed')
  expect(lists.map((r) => r.query?.organizationId)).toEqual(['org_acme', 'org_beta'])
  expect(byLabel(container, 'Email')?.value).toBe('')
})
