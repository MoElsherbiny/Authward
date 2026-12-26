import { afterEach, describe, expect, it, vi } from 'vitest'
import { type FakeClient, fail, field, type Kit, ok, press, title } from './kit'

const SESSION = {
  user: { id: 'u1', name: 'Ada', email: 'ada@example.com', image: null, twoFactorEnabled: false },
  session: { id: 's1', activeOrganizationId: 'org_1' },
}
const PLAIN = { password: true, trustDeviceDays: 0 }

/**
 * Uses a kit's hosted pages. `resolve` is `resolveAuthPage` with every page on: the tooling
 * folder can't import it itself.
 */
export function pagesSuite<C extends FakeClient>(
  kit: Kit<C>,
  resolve: (address: string) => { page: string } | null,
): void {
  const { fakeClient, flush, type, submit } = kit
  const open = async (
    address: string,
    settings: Record<string, unknown> = {},
    client: C = fakeClient(),
  ): Promise<{ root: HTMLElement; navigate: ReturnType<typeof vi.fn> }> => {
    const navigate = vi.fn()
    const { root } = await kit.mount('AuthPage', {
      client,
      settings: { route: resolve(address), features: PLAIN, navigate, ...settings },
    })
    await flush()
    return { root, navigate }
  }
  const cards = (root: HTMLElement): (string | null)[] =>
    [...root.querySelectorAll('.ag-card')].map((card) => card.getAttribute('data-step'))

  afterEach(() => {
    document.body.replaceChildren()
  })

  describe('hosted pages', () => {
    it('signs in, then goes to the safe ?next= address', async () => {
      const client = fakeClient()
      const { root, navigate } = await open('/auth?next=%2Fbilling', {}, client)
      await type(field(root, 'Email'), 'ada@example.com')
      await type(field(root, 'Password'), 'secret pass')
      await submit(root)
      await flush()
      expect(navigate).toHaveBeenCalledWith('/billing')
      expect(client.requests[0]?.body).toMatchObject({
        callbackURL: '/auth/two-factor?next=%2Fbilling',
      })
      expect(root.querySelectorAll('main[data-page="sign-in"]')).toHaveLength(1)
    })

    it('finishes a second step after a redirect', async () => {
      const address = '/auth/two-factor?next=%2Fbilling&challenge=totp&methods=totp'
      const { root, navigate } = await open(address)
      expect(navigate).not.toHaveBeenCalled()
      await type(field(root, 'Authenticator app'), '123456')
      await submit(root)
      await flush()
      expect(navigate).toHaveBeenCalledWith('/billing')
    })

    it('goes straight on when nothing is left to do', async () => {
      const { navigate } = await open('/auth/two-factor?next=%2Fbilling')
      expect(navigate).toHaveBeenCalledWith('/billing')
    })

    it('says in plain words why a redirect failed', async () => {
      const { root } = await open('/auth/two-factor?error=state_mismatch')
      expect(title(root)).toBe('Sign in')
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Start again.')
    })

    it('forwards signed-in people, except with prompt=login', async () => {
      const plain = await open('/auth/sign-in?next=%2Fbilling', { session: SESSION })
      const again = await open('/auth/sign-in?next=%2Fbilling&prompt=login', { session: SESSION })
      expect(plain.navigate).toHaveBeenCalledWith('/billing')
      expect(again.navigate).not.toHaveBeenCalled()
      expect(field(again.root, 'Password')).not.toBeNull()
    })

    it('sends people with no session to sign in, then back', async () => {
      const { root, navigate } = await open('/auth/account')
      expect(navigate).toHaveBeenCalledWith('/auth/sign-in?next=%2Fauth%2Faccount')
      expect(root.querySelector('form')).toBeNull()
    })

    it('lets an invited person sign up first and come back', async () => {
      const client = fakeClient()
      client.reply('/organization/get-invitation', fail('UNAUTHORIZED', 401))
      const { root } = await open('/auth/accept-invitation?invitationId=inv_1', {}, client)
      const links = [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'))
      const back = 'next=%2Fauth%2Faccept-invitation%3FinvitationId%3Dinv_1'
      expect(links).toEqual([`/auth/sign-in?${back}`, `/auth/sign-up?${back}`])
    })

    it('asks the server what is on, and shows only those settings', async () => {
      const client = fakeClient()
      const emailPassword = { enabled: true, signUp: true, minPasswordLength: 12 }
      const plugins = { 'two-factor': {}, passkey: {} }
      client.reply(
        '/ui-config',
        ok({ emailPassword, plugins, changeEmail: true, hasPassword: false }),
      )
      const settings = { session: SESSION, features: undefined }
      const { root } = await open('/auth/account', settings, client)
      await flush()
      expect(cards(root)).toEqual(['profile', 'form', 'form', 'off', 'passkeys', 'sessions'])
      expect(root.textContent).toContain('Set a password')
      expect(root.textContent).not.toContain('Current password')
    })

    it('lets someone back to their personal account when the list fails to load', async () => {
      const client = kit.fakeClient()
      client.reply('/organization/list', fail('NETWORK_ERROR', 503))
      const props = { activeOrganizationId: 'o1' }
      const { root } = await kit.mount('OrganizationSwitcher', { client, props })
      expect(root.querySelector('li')?.textContent).not.toContain('Open now')
      await kit.click(press(root, 'Open'))
      const sent = client.requests.find((r) => r.path === '/organization/set-active')
      expect(sent?.body).toEqual({ organizationId: null })
      expect(root.querySelector('li')?.textContent).toContain('Open now')
    })

    it('shows the members of the open organization', async () => {
      const { root } = await open('/auth/organization', { session: SESSION })
      expect(cards(root)).toContain('members')
    })
  })
}
