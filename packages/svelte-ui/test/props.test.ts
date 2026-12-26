import { mount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import Changing from './Changing.svelte'
import { byLabel, click, fakeClient, flush, type } from './render'

afterEach(() => {
  document.body.replaceChildren()
})

it('manages the organization that is open now, and keeps typed text while nothing changed', async () => {
  // Arrange
  const client = fakeClient()
  const root = document.createElement('div')
  document.body.append(root)
  mount(Changing, { target: root, props: { client } })
  await flush()
  await type(byLabel(root, 'Email'), 'half-typed')
  // Act
  await click(root.querySelector('#same'))
  const kept = byLabel(root, 'Email')?.value
  await click(root.querySelector('#other'))
  await flush()
  // Assert
  const lists = client.requests.filter((r) => r.path === '/organization/list-members')
  expect(kept).toBe('half-typed')
  expect(lists.map((r) => r.query?.organizationId)).toEqual(['org_acme', 'org_beta'])
  expect(byLabel(root, 'Email')?.value).toBe('')
})
