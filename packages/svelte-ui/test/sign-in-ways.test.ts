import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, ok } from '../../../tooling/ui-tests/kit'
import {
  ApiKeys,
  Consent,
  DeviceApproval,
  EmailOtp,
  MagicLink,
  SignIn,
  SignUp,
  Sso,
  StepUp,
  TwoFactorSetup,
} from '../src'
import { button, byLabel, click, fakeClient, flush, render, submit, type } from './render'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const heading = (root: HTMLElement): string | undefined =>
  root.querySelector('h2')?.textContent?.trim()
const alerted = (root: HTMLElement): string | undefined =>
  root.querySelector('[role="alert"]')?.textContent?.trim()

describe('other ways to sign in and up (Svelte)', () => {
  it('sends a link by email, and offers to send it again', async () => {
    // Arrange
    const client = fakeClient()
    const onback = vi.fn()
    const props = { email: 'ada@example.com', onback }
    const { container } = await render(MagicLink, props, { client })
    // Act
    await submit(container)
    const resend = [...container.querySelectorAll('button')].find((item) =>
      item.textContent?.startsWith('Send again'),
    )
    await click(button(container, 'Other ways to sign in'))
    // Assert
    expect(heading(container)).toBe('Check your email')
    expect(button(container, 'Email me a link')).toBeUndefined()
    expect(resend?.disabled).toBe(true)
    expect(onback).toHaveBeenCalledOnce()
  })

  it('goes to the company’s sign-in page, or says that there is none', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/sso', fail('SSO_NOT_FOUND', 404))
    client.reply('/sign-in/sso', ok({ url: 'https://idp.test/login' }))
    const navigate = vi.fn()
    const { container } = await render(Sso, { email: 'a@corp.test' }, { client, navigate })
    // Act
    await submit(container)
    const refused = alerted(container)
    const stayed = navigate.mock.calls.length
    await type(byLabel(container, 'Work email'), 'ada@corp.test')
    await submit(container)
    // Assert
    expect(refused).toContain('We couldn’t find single sign-on for this email.')
    expect(stayed).toBe(0)
    expect(navigate).toHaveBeenCalledWith('https://idp.test/login')
    expect(heading(container)).toBe('Taking you there…')
  })

  it('goes back from the code to the address, and makes people wait for another code', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(EmailOtp, { email: 'ada@example.com' }, { client })
    // Act
    await submit(container)
    await click(button(container, 'Use a different email'))
    const address = byLabel(container, 'Email')?.value
    await submit(container)
    const waiting = alerted(container)
    // Assert
    expect(address).toBe('ada@example.com')
    expect(client.requests).toHaveLength(1)
    expect(waiting).toContain('Too many requests')
  })

  it('signs up with a code by email, keeps the typed address and comes back', async () => {
    // Arrange
    const client = fakeClient()
    const onsignedin = vi.fn()
    const features = { emailCode: true, magicLink: true, phoneCode: true }
    const { container } = await render(SignUp, { onsignedin }, { client, features })
    await type(byLabel(container, 'Email'), 'ada@example.com')
    // Act
    const titles: (string | undefined)[] = []
    for (const label of ['Email me a sign-in link', 'Text me a code', 'Email me a code']) {
      await click(button(container, label))
      titles.push(heading(container))
      if (label !== 'Email me a code') await click(button(container, 'Other ways to sign in'))
    }
    const kept = byLabel(container, 'Email')?.value
    await submit(container)
    await type(byLabel(container, 'Code'), '123456')
    await submit(container)
    await flush()
    // Assert
    expect(titles).toEqual(['Sign in with email', 'Sign in with your phone', 'Sign in with a code'])
    expect(kept).toBe('ada@example.com')
    expect(heading(container)).toBe('You’re signed in')
    expect(onsignedin).toHaveBeenCalledOnce()
  })

  it('offers only the other ways where sign-up with a password is off', async () => {
    // Act
    const features = { signUp: false, emailCode: true }
    const provider = { client: fakeClient(), features }
    const { container } = await render(SignUp, {}, provider)
    // Assert
    expect(container.querySelector('form')).toBeNull()
    expect(button(container, 'Email me a code')).toBeDefined()
  })

  it('leaves out the sign-up link where sign-up is closed', async () => {
    // Arrange
    const links = { signUp: '/up' }
    const closed = { client: fakeClient(), links, features: { signUp: false } }
    // Act
    const { container } = await render(SignIn, {}, closed)
    // Assert
    expect(container.querySelector('a[href="/up"]')).toBeNull()
  })
})

describe('confirming and approving (Svelte)', () => {
  it('sends a code by text or email, or takes a passkey', async () => {
    // Arrange
    const client = fakeClient()
    const signIn = vi.fn(async () => ok({}))
    const onconfirmed = vi.fn()
    const oncancel = vi.fn()
    const features = { phoneCode: true, passkey: true }
    const provider = { client, features, passkey: { signIn } }
    const { container } = await render(StepUp, { onconfirmed, oncancel }, provider)
    // Act
    await click(button(container, 'Cancel'))
    await click(button(container, 'Send a code to my phone'))
    const sent = client.requests[0]
    const waits = [...container.querySelectorAll('button')].filter((item) => item.disabled).length
    await click(button(container, 'Use a passkey'))
    await flush()
    // Assert
    expect(oncancel).toHaveBeenCalledOnce()
    expect(sent).toMatchObject({ path: '/two-factor/step-up/send-code', body: { method: 'sms' } })
    expect(waits).toBe(2)
    expect(signIn).toHaveBeenCalledWith({ use: 'step-up' })
    expect(onconfirmed).toHaveBeenCalledOnce()
  })

  it('asks for a sign-in before a device, and refuses one', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/device', fail('UNAUTHORIZED', 401))
    const links = { signIn: '/in' }
    const signedOut = await render(DeviceApproval, {}, { client, links })
    const signedIn = await render(DeviceApproval, { userCode: 'WDJBMJHT' }, { client })
    // Act
    await type(byLabel(signedOut.container, 'Code on your device'), 'WDJB-MJHT')
    await submit(signedOut.container)
    client.reply('/device', ok({ clientName: 'Acme CLI' }))
    await submit(signedIn.container)
    await click(button(signedIn.container, 'No, that wasn’t me'))
    await flush()
    // Assert
    expect(signedOut.container.querySelector('a')?.getAttribute('href')).toBe('/in')
    expect(heading(signedIn.container)).toBe('The sign-in was refused')
    expect(client.requests.at(-1)?.path).toBe('/device/deny')
  })

  it('tries a consent request again, refuses it and stays when there is nowhere to go', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/oidc/consent', fail('NETWORK_ERROR', 0))
    const known = { clientName: 'Notes', verified: true, scopes: [], redirectKind: 'web' }
    client.reply('/oidc/consent', ok(known))
    const navigate = vi.fn()
    const props = { consentRequest: 'req_1' }
    const { container } = await render(Consent, props, { client, navigate })
    // Act
    await click(button(container, 'Try again'))
    await flush()
    const text = container.textContent
    await click(button(container, 'Don’t allow'))
    await flush()
    // Assert
    expect(text).toContain('Notes wants to use your account')
    expect(text).not.toContain('nobody checked its name')
    expect(client.requests.at(-1)?.body).toEqual({ consentRequest: 'req_1', accept: false })
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('secrets on screen (Svelte)', () => {
  it.each([
    ['says so when the clipboard took it', async () => undefined, 'Copied'],
    ['stays as it was when the clipboard refused', () => Promise.reject(new Error('no')), 'Copy'],
  ])('copies a new key and %s', async (_name, write, label) => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/create', ok({ key: 'ag_secret' }))
    const writeText = vi.fn(write)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { container } = await render(ApiKeys, {}, { client })
    await type(byLabel(container, 'Key name'), 'CI')
    await submit(container)
    // Act
    await click(button(container, 'Copy'))
    await flush()
    // Assert
    expect(writeText).toHaveBeenCalledWith('ag_secret')
    expect(button(container, label)).toBeDefined()
  })

  it('goes straight to the backup codes for a method with no app to add', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/enable', ok({ totpURI: null, backupCodes: ['one'] }))
    const props = { enabled: false, requirePassword: true, method: 'email-otp' }
    const { container } = await render(TwoFactorSetup, props, { client })
    // Act
    await click(button(container, 'Turn on'))
    await type(byLabel(container, 'Password'), 'my password')
    await submit(container)
    // Assert
    expect(client.requests[0]?.body).toMatchObject({ method: 'email-otp' })
    expect(container.querySelector('.ag-secret')).toBeNull()
    expect(heading(container)).toBe('Save your backup codes')
    expect(container.querySelector('.ag-codes')?.textContent?.trim()).toBe('one')
  })
})
