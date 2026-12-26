import h from '@solidjs/h'
import { render } from '@solidjs/web'
import { createSignal } from 'solid-js'
import { afterEach, expect, it } from 'vitest'
import { AuthUIProvider, OrganizationMembers } from '../src'
import { byLabel, fakeClient, flush, type } from './render'

afterEach(() => {
  document.body.replaceChildren()
})

it('manages the organization that is open now, and keeps typed text while nothing changed', async () => {
  // Arrange
  const client = fakeClient()
  const [organizationId, setOrganizationId] = createSignal('org_acme')
  const [roles, setRoles] = createSignal(['member', 'admin'])
  const root = document.createElement('div')
  document.body.append(root)
  const screen = h(OrganizationMembers, {
    organizationId: () => organizationId(),
    roles: () => roles(),
  })
  render(h(AuthUIProvider, { client }, screen), root)
  await flush()
  await type(byLabel(root, 'Email'), 'half-typed')
  // Act
  setRoles(['member', 'admin'])
  await flush()
  const kept = byLabel(root, 'Email')?.value
  setOrganizationId('org_beta')
  await flush()
  // Assert
  const lists = client.requests.filter((r) => r.path === '/organization/list-members')
  expect(kept).toBe('half-typed')
  expect(lists.map((r) => r.query?.organizationId)).toEqual(['org_acme', 'org_beta'])
  expect(byLabel(root, 'Email')?.value).toBe('')
})
