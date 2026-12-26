import { beforeEach, describe, expect, it, vi } from 'vitest'

const browser = vi.hoisted(() => ({
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
  sendSignal: vi.fn(),
}))

vi.mock('@simplewebauthn/browser', () => ({
  ...browser,
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}))

import { addPasskey, type PasskeyAuthClient, signUpWithPasskey, syncPasskeys } from '../src/client'

/** A client that gives these answers by path. An `Error` becomes the error of the answer. */
function fakeClient(answers: Record<string, unknown>) {
  const bodies: unknown[] = []
  const refetch = vi.fn(async () => {})
  const client: PasskeyAuthClient = {
    $fetch: async ({ path, body }) => {
      bodies.push(body)
      const data = path in answers ? answers[path] : { ok: true }
      if (data instanceof Error)
        return { data: null, error: { status: 400, code: data.message, message: data.message } }
      return { data: data as never, error: null }
    },
    $session: { refetch },
  }
  return { client, bodies, refetch }
}

beforeEach(() => {
  for (const mock of Object.values(browser)) mock.mockReset()
  browser.startRegistration.mockResolvedValue({ id: 'new' })
})

describe('passkey client when the server says no', () => {
  it('keeps the session as it is when the sign-up is refused', async () => {
    // Arrange
    const { client, bodies, refetch } = fakeClient({
      '/sign-up/passkey': new Error('INVALID_TOKEN'),
    })

    // Act
    const result = await signUpWithPasskey(client, { token: 'link' })

    // Assert
    expect(result.error?.code).toBe('INVALID_TOKEN')
    expect(bodies.at(-1)).toEqual({ token: 'link', response: { id: 'new' } })
    expect(refetch).not.toHaveBeenCalled()
  })

  it('opens no prompt for an empty answer', async () => {
    // Arrange
    const { client } = fakeClient({ '/passkey/generate-register-options': null })

    // Act
    const result = await addPasskey(client)

    // Assert
    expect(result).toMatchObject({ data: null, error: { status: 0, code: 'EMPTY_RESPONSE' } })
    expect(browser.startRegistration).not.toHaveBeenCalled()
  })

  it('tells the password manager nothing when the passkeys can not be read', async () => {
    // Arrange
    const { client } = fakeClient({ '/passkey/signal-data': new Error('UNAUTHORIZED') })

    // Act
    const result = await syncPasskeys(client)

    // Assert
    expect(result.error?.code).toBe('UNAUTHORIZED')
    expect(browser.sendSignal).not.toHaveBeenCalled()
  })
})
