import { afterEach, describe, expect, it, vi } from 'vitest'
import { SETTINGS } from './cases'
import { type FakeClient, fail, field, type Kit, ok, press, title } from './kit'

const challenge = { challenge: 'totp', methods: ['totp', 'backup-code'] }

/** Uses the sign-in, request and prompt screens of a kit the way a person would. */
export function screensSuite<C extends FakeClient>(kit: Kit<C>): void {
  const { fakeClient, flush, click, type, submit } = kit
  const paths = (client: C): string[] => client.requests.map((request) => request.path)
  const open = async (
    screen: string,
    client: C,
    options: Omit<Parameters<Kit<C>['mount']>[1], 'client'> = {},
  ): Promise<HTMLElement> => {
    const settings = { ...SETTINGS, ...options.settings }
    const { root } = await kit.mount(screen, { ...options, client, settings })
    await flush()
    return root
  }

  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  describe('signing in', () => {
    it('sends the browser to a provider, with failures sent to their own page', async () => {
      const client = fakeClient()
      client.reply('/sign-in/social', ok({ url: 'https://github.com/login' }))
      const navigate = vi.fn()
      const features = { providers: [{ id: 'github', label: 'GitHub' }] }
      const settings = { features, navigate, callbackURL: '/app', errorCallbackURL: '/in' }
      const root = await open('SignIn', client, { settings })
      await click(press(root, 'Continue with GitHub'))
      await flush()
      expect(navigate).toHaveBeenCalledWith('https://github.com/login')
      expect(client.requests[0]?.body).toMatchObject({
        callbackURL: '/app',
        errorCallbackURL: '/in',
      })
    })

    it('asks for the second step after an email code, then reports the sign-in once', async () => {
      const client = fakeClient()
      client.reply('/sign-in/email-otp', ok(challenge))
      const signedIn = vi.fn()
      const root = await open('SignIn', client, {
        settings: { features: { emailCode: true } },
        events: { signedIn },
      })
      await click(press(root, 'Email me a code'))
      await type(field(root, 'Email'), 'ada@example.com')
      await submit(root)
      await flush()
      const wait = [...root.querySelectorAll('button')].find((b) =>
        /^Send again in/.test(b.textContent ?? ''),
      )
      expect(wait?.disabled).toBe(true)
      await type(field(root, 'Code'), '123456')
      await submit(root)
      await flush()
      expect(title(root)).toBe('Two-step verification')
      expect(signedIn).not.toHaveBeenCalled()
      await type(field(root, 'Authenticator app'), '654321')
      await submit(root)
      await flush()
      expect(signedIn).toHaveBeenCalledTimes(1)
      expect(paths(client).at(-1)).toBe('/two-factor/verify')
    })

    it('signs in with a passkey', async () => {
      const signIn = vi.fn(async () => ok({ user: {} }))
      const signedIn = vi.fn()
      const settings = { features: { passkey: true }, passkey: { signIn } }
      const root = await open('SignIn', fakeClient(), { settings, events: { signedIn } })
      expect(field(root, 'Email')?.getAttribute('autocomplete')).toBe('username webauthn')
      await click(press(root, 'Use a passkey'))
      await flush()
      expect(signedIn).toHaveBeenCalledTimes(1)
    })

    it('goes back from another way to sign in, and leaves out what is off', async () => {
      const root = await open('SignIn', fakeClient(), { settings: { features: { sso: ['sso'] } } })
      expect(press(root, 'Use a passkey')).toBeUndefined()
      expect(press(root, 'Email me a code')).toBeUndefined()
      await click(press(root, 'Use single sign-on'))
      expect(title(root)).toBe('Single sign-on')
      await click(press(root, 'Other ways to sign in'))
      expect(title(root)).toBe('Sign in')
    })

    it('offers to send the verification email again', async () => {
      const client = fakeClient()
      client.reply('/sign-in/email', fail('EMAIL_NOT_VERIFIED', 403))
      const root = await open('SignIn', client)
      await type(field(root, 'Email'), 'ada@example.com')
      await type(field(root, 'Password'), 'pw')
      await submit(root)
      await flush()
      await click(press(root, 'Send the verification email again'))
      await flush()
      expect(client.requests.at(-1)).toMatchObject({
        path: '/send-verification-email',
        body: { email: 'ada@example.com' },
      })
    })
  })

  describe('confirming it is you', () => {
    it('holds a call, asks for a code and finishes the call by itself', async () => {
      const client = fakeClient()
      client.reply('/api-key/create', fail('STEP_UP_REQUIRED', 403))
      client.reply('/api-key/create', ok({ key: 'ak_secret' }))
      const root = await open('ApiKeys', client)
      await type(field(root, 'Key name'), 'CI')
      await submit(root)
      await flush()
      const dialog = root.querySelector('dialog')
      if (!dialog) throw new Error('no prompt')
      expect(title(dialog)).toBe('Confirm it’s you')
      await type(field(dialog, 'Code'), '123456')
      await submit(dialog)
      await flush()
      await flush()
      expect(root.querySelector('dialog')).toBeNull()
      expect(root.textContent).toContain('ak_secret')
    })

    it('asks for the password when the session is too old, then finishes the call', async () => {
      const client = fakeClient()
      client.reply('/api-key/create', fail('SESSION_NOT_FRESH', 403))
      client.reply('/api-key/create', ok({ key: 'ak_secret' }))
      const root = await open('ApiKeys', client)
      await type(field(root, 'Key name'), 'CI')
      await submit(root)
      await flush()
      const dialog = root.querySelector('dialog') as HTMLElement
      await type(field(dialog, 'Password'), 'my password')
      await submit(dialog)
      await flush()
      await flush()
      expect(client.requests.find((r) => r.path === '/confirm-password')?.body).toEqual({
        password: 'my password',
      })
      expect(root.querySelector('dialog')).toBeNull()
      expect(root.textContent).toContain('ak_secret')
    })

    it('links to a new sign-in when the session is too old, and can be given up', async () => {
      const client = fakeClient()
      client.reply('/set-password', fail('SESSION_NOT_FRESH', 403))
      const links = { reauthenticate: '/in?prompt=login' }
      const settings = { links, features: { hasPassword: false } }
      const root = await open('SetPassword', client, { settings })
      await type(field(root, 'New password'), 'a long enough passphrase')
      await type(field(root, 'Confirm password'), 'a long enough passphrase')
      await submit(root)
      await flush()
      const dialog = root.querySelector('dialog') as HTMLElement
      expect(dialog.querySelector('input')).toBeNull()
      expect(dialog.querySelector('a')?.getAttribute('href')).toBe('/in?prompt=login')
      await click(press(dialog, 'Cancel'))
      await flush()
      expect(root.querySelector('dialog')).toBeNull()
      expect(root.textContent).toContain('Sign in again to continue.')
    })
  })

  describe('the account menu', () => {
    it('closes when something else on the page is pressed', async () => {
      const props = { user: { name: 'Ada', email: 'ada@example.com' } }
      const root = await open('UserButton', fakeClient(), { props })
      const trigger = root.querySelector('.ag-user-trigger') as HTMLElement
      const closed = trigger.hasAttribute('aria-controls')
      await click(trigger)
      expect(root.querySelector('.ag-user-menu')).not.toBeNull()
      expect([closed, trigger.hasAttribute('aria-controls')]).toEqual([false, true])
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await flush()
      expect(root.querySelector('.ag-user-menu')).toBeNull()
    })
  })

  describe('requests from other programs', () => {
    it('warns about an unchecked app and passes the answer on', async () => {
      const client = fakeClient()
      const navigate = vi.fn()
      client.reply('/oidc/consent', ok({ clientName: 'Notes', scopes: ['email'] }))
      client.reply('/oidc/consent', ok({ redirectTo: 'https://notes.example/cb?code=1' }))
      const props = { consentRequest: 'req_1' }
      const root = await open('Consent', client, { props, settings: { navigate } })
      expect(root.textContent).toContain('nobody checked its name')
      expect(root.textContent).toContain('See your email address')
      await click(press(root, 'Allow'))
      await flush()
      expect(client.requests.at(-1)?.body).toEqual({ consentRequest: 'req_1', accept: true })
      expect(navigate).toHaveBeenCalledWith('https://notes.example/cb?code=1')
    })

    it('shows where a device asks from before it can be approved', async () => {
      const client = fakeClient()
      client.reply('/device', ok({ clientName: 'Acme CLI', ipAddress: '203.0.113.7' }))
      const root = await open('DeviceApproval', client, { props: { userCode: 'WDJBMJHT' } })
      expect(client.requests).toHaveLength(0)
      await submit(root)
      await flush()
      expect(root.textContent).toContain('203.0.113.7')
      await click(press(root, 'Yes, sign it in'))
      await flush()
      expect(title(root)).toBe('Your device is signed in')
    })

    it('signs out only after a yes', async () => {
      const client = fakeClient()
      client.reply('/oidc/logout/confirm', ok({ clientName: null }))
      const root = await open('Logout', client, { props: { logoutRequest: 'out_1' } })
      expect(client.requests).toHaveLength(1)
      await click(press(root, 'Sign out'))
      await flush()
      expect(title(root)).toBe('You’re signed out')
    })
  })

  describe('a member’s role', () => {
    it('changes only on Save, however many roles someone browses past', async () => {
      const client = fakeClient()
      const user = { name: 'Sam', email: 'sam@example.com', image: null }
      client.reply(
        '/organization/list-members',
        ok([{ id: 'm1', userId: 'u2', role: 'member', user }]),
      )
      const root = await open('OrganizationMembers', client)
      const select = root.querySelector('li select') as HTMLSelectElement
      select.value = 'admin'
      select.dispatchEvent(new Event('change', { bubbles: true }))
      await flush()
      expect(paths(client)).not.toContain('/organization/update-member-role')
      await click(press(root, 'Save'))
      await flush()
      expect(
        client.requests.find((r) => r.path === '/organization/update-member-role')?.body,
      ).toMatchObject({
        memberId: 'm1',
        role: 'admin',
      })
    })
  })
}
