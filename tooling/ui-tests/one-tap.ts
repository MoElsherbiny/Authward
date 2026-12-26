import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type FakeClient, fail, field, type Kit, ok, title } from './kit'

interface Config {
  readonly client_id: string
  readonly auto_select: boolean
  readonly callback: (answer: { credential: string }) => void
}
interface Prompt {
  readonly config: Config
  readonly listener: (moment: unknown) => void
}

const PLAIN = { password: true, trustDeviceDays: 0 }
const GOOGLE = { ...PLAIN, providers: [{ id: 'google', label: 'Google' }] }
const oneTap = { clientId: 'client-1' }

/**
 * Uses Google One Tap on a kit's sign-in screen, with a stand-in for Google's script. `resolve`
 * is `resolveAuthPage`: the tooling folder can't import it itself.
 */
export function oneTapSuite<C extends FakeClient>(
  kit: Kit<C>,
  resolve: (address: string) => { page: string } | null,
): void {
  let prompts: Prompt[]
  let cancel: ReturnType<typeof vi.fn>

  beforeEach(() => {
    let config: Config
    prompts = []
    cancel = vi.fn()
    const id = {
      initialize: (given: Config) => {
        config = given
      },
      prompt: (listener: Prompt['listener']) => void prompts.push({ config, listener }),
      cancel,
    }
    vi.stubGlobal('google', { accounts: { id } })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  /** Waits for the helper, which loads on its own the first time. */
  const prompted = async (): Promise<Prompt> => {
    for (let turn = 0; turn < 200 && prompts.length === 0; turn++) await kit.flush()
    const [prompt] = prompts
    if (!prompt) throw new Error('no prompt')
    return prompt
  }
  const pick = async (): Promise<void> => {
    const { config } = await prompted()
    config.callback({ credential: 'id-token' })
    await kit.flush()
    await kit.flush()
  }
  const signIn = (client: C, features: object, events = {}): ReturnType<Kit<C>['mount']> =>
    kit.mount('SignIn', { client, props: { oneTap }, settings: { features }, events })
  const alertText = (root: HTMLElement): string =>
    [...root.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent).join('')

  describe('Google One Tap', () => {
    it('prompts once while the sign-in screen shows, and closes with it', async () => {
      const { root, unmount } = await signIn(kit.fakeClient(), PLAIN)
      const { config } = await prompted()
      await kit.type(field(root, 'Email'), 'ada@example.com')
      await kit.flush()
      expect(config).toMatchObject({ client_id: 'client-1', auto_select: false })
      expect(prompts).toHaveLength(1)
      expect(cancel).not.toHaveBeenCalled()
      unmount()
      await kit.flush()
      expect(cancel).toHaveBeenCalledTimes(1)
    })

    it('is off unless it is asked for', async () => {
      await kit.mount('SignIn', { client: kit.fakeClient(), settings: { features: GOOGLE } })
      for (let turn = 0; turn < 10; turn++) await kit.flush()
      expect(prompts).toEqual([])
      expect(document.querySelector('script')).toBeNull()
    })

    it('finishes like every other way to sign in', async () => {
      const client = kit.fakeClient()
      const signedIn = vi.fn()
      await signIn(client, GOOGLE, { signedIn })
      await pick()
      expect(client.requests.at(-1)).toMatchObject({
        path: '/sign-in/social',
        body: { provider: 'google', idToken: { token: 'id-token' } },
      })
      expect(signedIn).toHaveBeenCalledTimes(1)
    })

    it('asks for the second step when one is due', async () => {
      const client = kit.fakeClient()
      const signedIn = vi.fn()
      client.reply('/sign-in/social', ok({ challenge: 'totp', methods: ['totp'] }))
      const { root } = await signIn(client, GOOGLE, { signedIn })
      await pick()
      expect(field(root, 'Authenticator app')).not.toBeNull()
      expect(signedIn).not.toHaveBeenCalled()
    })

    it.each([
      ['with a Google button', GOOGLE],
      ['without one', PLAIN],
    ])('says why the server refused, %s', async (_name, features) => {
      const client = kit.fakeClient()
      client.reply('/sign-in/social', fail('SIGNUP_DISABLED', 403))
      const { root } = await signIn(client, features)
      await pick()
      expect(alertText(root)).not.toBe('')
      expect(alertText(root)).not.toContain('raw server text')
      expect(title(root)).toBe('Sign in')
    })

    it.each(['skipped', 'dismissed'])('says nothing when the prompt was %s', async (kind) => {
      const client = kit.fakeClient()
      const { root } = await signIn(client, GOOGLE)
      const { listener } = await prompted()
      const before = root.innerHTML
      listener({
        isSkippedMoment: () => kind === 'skipped',
        isDismissedMoment: () => kind === 'dismissed',
        getDismissedReason: () => 'cancel_called',
      })
      await kit.flush()
      expect(root.innerHTML).toBe(before)
      expect(client.requests).toEqual([])
    })

    it('closes when the password got someone to the second step', async () => {
      const client = kit.fakeClient()
      client.reply('/sign-in/email', ok({ challenge: 'totp', methods: ['totp'] }))
      const { root } = await signIn(client, PLAIN)
      await prompted()
      await kit.type(field(root, 'Email'), 'ada@example.com')
      await kit.type(field(root, 'Password'), 'secret pass')
      await kit.submit(root)
      await kit.flush()
      expect(field(root, 'Authenticator app')).not.toBeNull()
      expect(cancel).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['/auth/sign-in?next=%2Fbilling', true],
      ['/auth/sign-in?next=%2Fbilling&prompt=login', false],
    ])('works on the hosted page %s', async (address, autoSelect) => {
      const navigate = vi.fn()
      const settings = {
        route: resolve(address),
        features: PLAIN,
        navigate,
        oneTap: { ...oneTap, autoSelect: true },
      }
      await kit.mount('AuthPage', { client: kit.fakeClient(), settings })
      expect((await prompted()).config.auto_select).toBe(autoSelect)
      await pick()
      expect(navigate).toHaveBeenCalledWith('/billing')
    })
  })
}
