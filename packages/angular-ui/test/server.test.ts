import { createApplication } from '@angular/platform-browser'
import { authPageNames, authwardStyles, resolveAuthPage } from '@authward/ui-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { angularKit } from './kit'
import { fakeClient } from './render'

// Angular reads this flag to tell that it renders on a server, where nothing may be loaded
// and no address opened. The platform-server package itself isn't part of this test.
const flags = globalThis as { ngServerMode?: boolean | undefined }

// Angular 21.0 can't be handed a platform, which it asks for in server mode without the
// platform-server package. The peer range starts there, so peer-floors.mjs runs this file on it.
const test = it.skipIf(createApplication.length < 2)

beforeEach(() => {
  flags.ngServerMode = true
})

afterEach(() => {
  flags.ngServerMode = undefined
  document.body.replaceChildren()
})

test.each([
  ['SignIn', { oneTap: { clientId: 'c' } }],
  ['OrganizationMembers', {}],
  ['AcceptInvitation', { invitationId: 'inv_1' }],
  ['Consent', { consentRequest: 'req_1' }],
  ['UserButton', { user: { email: 'a@b.co' } }],
] as const)('%s asks for nothing while it renders on a server', async (name, props) => {
  // Arrange
  const client = fakeClient()
  // Act
  const { root } = await angularKit.mount(name, { client, props })
  // Assert
  expect(root.querySelector('.ag-root > *')).not.toBeNull()
  expect(client.requests).toEqual([])
  expect(document.querySelector('script')).toBeNull()
})

test('leaves redirects and the feature request of a hosted page to the browser', async () => {
  // Arrange
  const client = fakeClient()
  const navigate = vi.fn()
  const route = resolveAuthPage('/auth/account', null, { pages: authPageNames })
  // Act
  const { root } = await angularKit.mount('AuthPage', { client, settings: { route, navigate } })
  // Assert
  expect(root.querySelector('main')?.getAttribute('data-page')).toBe('account')
  expect(navigate).not.toHaveBeenCalled()
  expect(client.requests).toEqual([])
})

test('includes the built-in stylesheet during server rendering unless unstyled', async () => {
  // Arrange
  const client = fakeClient()
  // Act
  const styled = await angularKit.mount('SignIn', {
    client,
    settings: { nonce: 'ssr-nonce' },
  })
  const plain = await angularKit.mount('SignIn', {
    client,
    settings: { unstyled: true },
  })
  // Assert
  const tag = styled.root.querySelector('style')
  expect(tag?.textContent).toBe(authwardStyles)
  expect(tag?.getAttribute('nonce')).toBe('ssr-nonce')
  expect(plain.root.querySelector('style')).toBeNull()
})
