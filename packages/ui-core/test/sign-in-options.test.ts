import { afterEach, describe, expect, it, vi } from 'vitest'
import { signInOptionsFlow, signUpFlow, ssoFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('signInOptionsFlow', () => {
  it('returns the provider page, with failures sent to their own address', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/social', ok({ url: 'https://github.com/login', redirect: false }))
    const flow = signInOptionsFlow(client, { callbackURL: '/app', errorCallbackURL: '/sign-in' })
    // Act
    const url = await flow.social('github')
    // Assert
    expect(url).toBe('https://github.com/login')
    expect(client.requests[0]?.body).toEqual({
      provider: 'github',
      callbackURL: '/app',
      errorCallbackURL: '/sign-in',
      disableRedirect: true,
    })
  })

  it('refuses an address that is not https, and an odd provider id', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/social', ok({ url: 'javascript:alert(1)' }))
    const flow = signInOptionsFlow(client)
    // Act
    const odd = await flow.social('../evil')
    const url = await flow.social('github')
    // Assert
    expect([odd, url]).toEqual([null, null])
    expect(client.requests).toHaveLength(1)
    expect(flow.get().error?.message).toBe('errors.providerFailed')
  })

  it('goes on to the second step when a passkey sign-in is challenged', async () => {
    // Arrange
    const passkey = async () => ok({ challenge: 'totp', methods: ['totp'] })
    const flow = signInOptionsFlow(fakeClient(), { passkey })
    // Act
    await flow.passkey()
    // Assert
    expect(flow.get()).toMatchObject({ step: 'two-factor', data: { method: 'totp' } })
  })

  it('offers passkeys in autofill only where the browser can, and quietly', async () => {
    // Arrange
    const passkey = vi.fn(async () => fail('PASSKEY_PROMPT_FAILED', 0))
    const client = fakeClient()
    const flow = signInOptionsFlow(client, { passkey })
    // Act
    const without = await flow.autofill()
    const calls = passkey.mock.calls.length
    vi.stubGlobal('PublicKeyCredential', { isConditionalMediationAvailable: async () => true })
    const closed = await flow.autofill()
    const afterClose = flow.get()
    passkey.mockResolvedValueOnce(ok({ user: {} }) as never)
    const picked = await flow.autofill()
    // Assert
    expect([without, calls, closed, picked]).toEqual([false, 0, false, true])
    expect(afterClose).toMatchObject({ status: 'idle', error: null })
    expect(passkey).toHaveBeenLastCalledWith({ autoFill: true })
    expect(flow.get().step).toBe('done')
  })
})

describe('ssoFlow', () => {
  it('looks in every kind of connection before it gives up', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/sso', fail('SSO_NOT_FOUND', 404))
    client.reply('/sign-in/saml', ok({ url: 'https://idp.acme.com/saml' }))
    const flow = ssoFlow(client, { connections: ['sso', 'saml'], email: 'ada@acme.com' })
    // Act
    const url = await flow.submit()
    // Assert
    expect(url).toBe('https://idp.acme.com/saml')
    expect(flow.get().step).toBe('leaving')
  })

  it('says so when no company matches the email', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/sso', fail('SSO_NOT_FOUND', 404))
    const flow = ssoFlow(client, { email: 'ada@nowhere.com' })
    // Act
    const url = await flow.submit()
    // Assert
    expect(url).toBeNull()
    expect(flow.get().error?.message).toBe('errors.ssoNotFound')
  })
})

describe('signUpFlow on check-email', () => {
  it('sends the verification email again, after a wait', async () => {
    // Arrange
    let now = 0
    const client = fakeClient()
    const flow = signUpFlow(client, { confirmPassword: false, now: () => now })
    flow.setField('name', 'Ada')
    flow.setField('email', 'ada@example.com')
    flow.setField('password', 'a long enough passphrase')
    await flow.submit()
    // Act
    const step = flow.get().step
    const early = await flow.resend()
    now = 61_000
    const later = await flow.resend()
    // Assert
    expect([step, early, later]).toEqual(['check-email', false, true])
    expect(client.requests.at(-1)).toMatchObject({
      path: '/send-verification-email',
      body: { email: 'ada@example.com' },
    })
  })
})
