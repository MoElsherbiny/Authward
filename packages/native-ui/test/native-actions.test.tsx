import { afterEach, describe, expect, it, vi } from 'vitest'
import { LinkedAccounts, MagicLink, type NativeActions, Passkeys, SignIn } from '../src'
import { button, byLabel, fakeClient, flush, press, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const features = {
  providers: [{ id: 'github', label: 'GitHub' }],
  sso: ['sso'],
  magicLink: true,
  passkey: true,
} as const
const signedIn = { data: { session: { id: 's1' } }, error: null }
const buttons = (container: HTMLElement) =>
  [...container.querySelectorAll('[role="button"]')].map((item) => item.textContent)

describe('sign-ins the device runs', () => {
  it('hides what this app can not finish when there is no native client', async () => {
    // Act
    const { container } = await render(<SignIn />, { client: fakeClient(), features })
    // Assert
    expect(buttons(container)).toEqual(['Show password', 'Sign in'])
  })

  it('signs in with a provider in the app, without opening an address', async () => {
    // Arrange
    const client = fakeClient()
    const onSignedIn = vi.fn()
    const signInSocial = vi.fn(async () => signedIn)
    const { container } = await render(<SignIn onSignedIn={onSignedIn} />, {
      client,
      features,
      native: { signInSocial },
    })
    // Act
    await press(button(container, 'Continue with GitHub'))
    // Assert
    expect(signInSocial).toHaveBeenCalledWith('github')
    expect(onSignedIn).toHaveBeenCalledOnce()
    expect(client.requests).toEqual([])
  })

  it('asks for the second step after single sign-on', async () => {
    // Arrange
    const signInSso = vi.fn(async () => ({
      data: { challenge: 'totp', methods: ['totp'] },
      error: null,
    }))
    const { container } = await render(<SignIn />, {
      client: fakeClient(),
      features: { ...features, password: false },
      native: { signInSso },
    })
    // Act
    await press(button(container, buttons(container)[0] ?? ''))
    await type(byLabel(container, 'Work email'), 'ada@acme.test')
    await press(button(container, 'Continue'))
    // Assert
    expect(signInSso).toHaveBeenCalledWith('ada@acme.test')
    expect(byLabel(container, 'Authenticator app')).not.toBeNull()
  })

  it('sends a magic link that opens the app', async () => {
    // Arrange
    const signInMagicLink = vi.fn(async () => ({ data: { status: true }, error: null }))
    const { container } = await render(<MagicLink email="ada@acme.test" />, {
      client: fakeClient(),
      native: { signInMagicLink },
    })
    // Act
    await press(button(container, 'Email me a link'))
    // Assert
    expect(signInMagicLink).toHaveBeenCalledWith({ email: 'ada@acme.test' })
    expect(container.querySelector('h2')?.textContent).toBe('Check your email')
  })

  it('connects an account through the app, and offers nothing without a way to', async () => {
    // Arrange
    const linkSocial = vi.fn(async () => ({ data: { status: true }, error: null }))
    const list = { data: [], error: null }
    const client = fakeClient()
    client.reply('/list-accounts', list)
    client.reply('/list-accounts', list)
    const plain = fakeClient()
    plain.reply('/list-accounts', list)
    // Act
    const without = await render(<LinkedAccounts />, { client: plain, features })
    const native: NativeActions = { linkSocial }
    const { container } = await render(<LinkedAccounts />, { client, features, native })
    await flush()
    await press(button(container, 'Connect GitHub'))
    // Assert
    expect(buttons(without.container)).toEqual([])
    expect(linkSocial).toHaveBeenCalledWith('github')
    expect(client.requests.map((r) => r.path)).toEqual(['/list-accounts', '/list-accounts'])
  })

  it('adds and uses passkeys with the prompts of the native client', async () => {
    // Arrange
    const addPasskey = vi.fn(async () => ({ data: {}, error: null }))
    const signInWithPasskey = vi.fn(async () => signedIn)
    const native = { addPasskey, signInWithPasskey }
    const client = fakeClient()
    const provider = { client, features, native }
    // Act
    const list = await render(<Passkeys />, provider)
    await flush()
    await press(button(list.container, 'Add a passkey'))
    const signIn = await render(<SignIn />, provider)
    await press(button(signIn.container, 'Use a passkey'))
    // Assert
    expect(addPasskey).toHaveBeenCalledOnce()
    expect(signInWithPasskey).toHaveBeenCalledWith({ use: undefined })
    expect(signIn.container.querySelector('h2')?.textContent).toBe('You’re signed in')
  })
})
