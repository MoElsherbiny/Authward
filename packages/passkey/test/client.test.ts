import { beforeEach, describe, expect, it, vi } from 'vitest'

const browser = vi.hoisted(() => ({
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
  sendSignal: vi.fn(),
  cancelCeremony: vi.fn(),
}))

vi.mock('@simplewebauthn/browser', () => ({
  ...browser,
  WebAuthnAbortService: { cancelCeremony: browser.cancelCeremony },
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: async () => true,
}))

import { addPasskey, type PasskeyAuthClient, passkeyClient, signInWithPasskey } from '../src/client'

type Call = { path: string; method: string; body?: unknown }

function fakeClient(answers: Record<string, unknown> = {}) {
  const calls: Call[] = []
  const refetch = vi.fn(async () => {})
  const client: PasskeyAuthClient = {
    $fetch: async (request) => {
      calls.push(request)
      const data = answers[request.path] ?? { ok: true }
      if (data instanceof Error)
        return { data: null, error: { status: 400, code: data.message, message: data.message } }
      return { data: data as never, error: null }
    },
    $session: { refetch },
  }
  return { client, calls, refetch }
}

describe('passkey client', () => {
  beforeEach(() => {
    browser.startRegistration.mockReset().mockResolvedValue({ id: 'new' })
    browser.startAuthentication.mockReset().mockResolvedValue({ id: 'used' })
  })

  it('tells the client which routes read and which start a session', () => {
    // Act
    const plugin = passkeyClient()

    // Assert
    expect(plugin.pathMethods['/passkey/list-user-passkeys']).toBe('GET')
    expect(plugin.sessionRoutes).toContain('/sign-in/passkey')
  })

  it('omits the optional display name for an unnamed passkey', async () => {
    const { client, calls } = fakeClient()
    const result = await addPasskey(client)
    expect(result.error).toBeNull()
    expect(calls.at(-1)?.body).toEqual({ response: { id: 'new' } })
  })

  it('adds a passkey with a name after the prompt', async () => {
    // Arrange
    const { client, calls } = fakeClient()

    // Act
    const result = await addPasskey(client, { name: 'Laptop' })

    // Assert
    expect(result.error).toBeNull()
    expect(calls.at(-1)).toEqual({
      path: '/passkey/verify-registration',
      method: 'POST',
      body: { response: { id: 'new' }, name: 'Laptop' },
    })
  })

  it('returns errors instead of throwing', async () => {
    // Arrange
    const refused = fakeClient({ '/passkey/generate-register-options': new Error('UNAUTHORIZED') })
    const cancelled = fakeClient()
    browser.startRegistration.mockRejectedValueOnce(new Error('The user cancelled'))
    browser.startAuthentication.mockRejectedValueOnce('nope')

    // Act
    const noSession = await addPasskey(refused.client)
    const cancel = await addPasskey(cancelled.client)
    const failed = await signInWithPasskey(cancelled.client)

    // Assert
    expect(noSession.error?.code).toBe('UNAUTHORIZED')
    expect(cancel.error).toMatchObject({
      code: 'PASSKEY_PROMPT_FAILED',
      message: 'The user cancelled',
    })
    expect(failed.error?.message).toBe('The passkey prompt failed.')
  })

  it('signs in with autofill and refreshes the session', async () => {
    // Arrange
    const { client, calls, refetch } = fakeClient()

    // Act
    const result = await signInWithPasskey(client, { autoFill: true })

    // Assert
    expect(result.error).toBeNull()
    expect(browser.startAuthentication).toHaveBeenCalledWith(
      expect.objectContaining({ useBrowserAutofill: true }),
    )
    expect(calls.map((call) => call.path)).toEqual([
      '/passkey/generate-authenticate-options',
      '/sign-in/passkey',
    ])
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('steps up without touching the session, and stops when options fail', async () => {
    // Arrange
    const ok = fakeClient()
    const broken = fakeClient({ '/passkey/two-factor-options': new Error('CHALLENGE_REQUIRED') })

    // Act
    await signInWithPasskey(ok.client, { use: 'step-up' })
    const refused = await signInWithPasskey(broken.client, { use: 'two-factor' })

    // Assert
    expect(ok.calls.map((call) => call.path)).toEqual([
      '/passkey/step-up-options',
      '/passkey/verify-step-up',
    ])
    expect(ok.refetch).not.toHaveBeenCalled()
    expect(refused.error?.code).toBe('CHALLENGE_REQUIRED')
  })
})
