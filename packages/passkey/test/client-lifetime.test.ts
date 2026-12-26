import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

import {
  addPasskey,
  type PasskeyAuthClient,
  removePasskey,
  signInWithPasskey,
  signUpWithPasskey,
  syncPasskeys,
} from '../src/client'

type Call = { path: string; method: string; body?: unknown; query?: unknown }
const OPTIONS = '/passkey/generate-authenticate-options'
const SIGNAL = {
  rpId: 'app.test',
  userId: 'aGFuZGxl',
  userName: 'ada@example.com',
  displayName: 'Ada',
  passkeys: [
    { id: '1', credentialId: 'one' },
    { id: '2', credentialId: 'two' },
  ],
}

/** A client that answers each path from a queue; the last answer repeats. */
function fakeClient(answers: Record<string, unknown[]>) {
  const calls: Call[] = []
  const refetch = vi.fn(async () => {})
  const client: PasskeyAuthClient = {
    $fetch: async (request) => {
      calls.push(request)
      const queue = answers[request.path] ?? [{ ok: true }]
      const next = queue.length > 1 ? queue.shift() : queue[0]
      if (next instanceof Error) {
        const status = next.message === 'offline' ? 0 : 400
        return { data: null, error: { status, code: next.message, message: next.message } }
      }
      return { data: next as never, error: null }
    },
    $session: { refetch },
  }
  return { client, calls, refetch, paths: () => calls.map((call) => call.path) }
}

/** A prompt that waits until it is cancelled, as autofill does. */
const waiting = () =>
  new Promise((_resolve, reject) => {
    browser.cancelCeremony.mockImplementationOnce(() => reject(new Error('aborted')))
  })

beforeEach(() => {
  vi.useFakeTimers()
  for (const mock of Object.values(browser)) mock.mockReset()
  browser.startRegistration.mockResolvedValue({ id: 'new' })
  browser.startAuthentication.mockResolvedValue({ id: 'used' })
  browser.sendSignal.mockResolvedValue(undefined)
})
afterEach(() => vi.useRealTimers())

describe('autofill on a page that stays open', () => {
  const options = { challenge: 'c', rpId: 'app.test', challengeExpiresIn: 300 }

  it('asks for a new challenge before the old one ends, and survives being offline', async () => {
    // Arrange
    const { client, paths } = fakeClient({ [OPTIONS]: [options, new Error('offline'), options] })
    browser.startAuthentication.mockImplementationOnce(waiting)

    // Act
    const result = signInWithPasskey(client, { autoFill: true })
    await vi.advanceTimersByTimeAsync(269_000)
    const before = paths().length
    await vi.advanceTimersByTimeAsync(20_000)

    // Assert
    expect(before).toBe(1)
    expect((await result).error).toBeNull()
    expect(paths()).toEqual([OPTIONS, OPTIONS, OPTIONS, '/sign-in/passkey'])
    expect(browser.startAuthentication.mock.calls[0]?.[0].optionsJSON).toEqual({
      challenge: 'c',
      rpId: 'app.test',
    })
  })

  it('asks once more when the answer came too late, and only once', async () => {
    // Arrange
    const expired = new Error('PASSKEY_CHALLENGE_EXPIRED')
    const once = fakeClient({ [OPTIONS]: [options], '/sign-in/passkey': [expired, { ok: true }] })
    const always = fakeClient({ [OPTIONS]: [options], '/sign-in/passkey': [expired] })

    // Act
    const recovered = await signInWithPasskey(once.client, { autoFill: true })
    const failed = await signInWithPasskey(always.client, { autoFill: true })

    // Assert
    expect(recovered.error).toBeNull()
    expect(failed.error?.code).toBe('PASSKEY_CHALLENGE_EXPIRED')
    expect(always.paths().filter((path) => path === '/sign-in/passkey')).toHaveLength(2)
  })

  it('stops when the page says so, and when another prompt takes over', async () => {
    // Arrange
    const { client, paths } = fakeClient({ [OPTIONS]: [options] })
    const page = new AbortController()
    browser.startAuthentication.mockImplementationOnce(waiting)
    const left = signInWithPasskey(client, { autoFill: true, signal: page.signal })
    await vi.advanceTimersByTimeAsync(1000)

    // Act
    page.abort()
    const stopped = await left
    browser.startAuthentication.mockRejectedValueOnce(new Error('another prompt'))
    const replaced = await signInWithPasskey(client, { autoFill: true })

    // Assert
    expect(stopped.error?.code).toBe('PASSKEY_PROMPT_FAILED')
    expect(replaced.error?.message).toBe('another prompt')
    expect(paths()).toEqual([OPTIONS, OPTIONS])
  })
})

describe('keeping password managers up to date', () => {
  it('reports a passkey the server does not know', async () => {
    // Arrange
    const { client } = fakeClient({
      [OPTIONS]: [{ rpId: 'app.test' }],
      '/sign-in/passkey': [new Error('PASSKEY_NOT_FOUND')],
    })

    // Act
    const result = await signInWithPasskey(client)

    // Assert
    expect(result.error?.code).toBe('PASSKEY_NOT_FOUND')
    expect(browser.sendSignal).toHaveBeenCalledExactlyOnceWith({
      signalName: 'unknownCredential',
      rpID: 'app.test',
      credentialID: 'used',
    })
  })

  it('sends the passkeys that are left after one is removed', async () => {
    // Arrange
    const done = fakeClient({ '/passkey/signal-data': [SIGNAL] })
    const refused = fakeClient({
      '/passkey/signal-data': [SIGNAL],
      '/passkey/delete-passkey': [new Error('STEP_UP_REQUIRED')],
    })

    // Act
    await removePasskey(done.client, { id: '1' })
    await removePasskey(refused.client, { id: '1' })

    // Assert
    expect(browser.sendSignal).toHaveBeenCalledExactlyOnceWith({
      signalName: 'allAcceptedCredentials',
      rpID: 'app.test',
      userID: 'aGFuZGxl',
      allAcceptedCredentialIDs: ['two'],
    })
  })

  it('syncs passkeys and names, and does not mind a browser without signals', async () => {
    // Arrange
    const { client } = fakeClient({ '/passkey/signal-data': [SIGNAL] })
    browser.sendSignal.mockRejectedValue(new Error('not supported'))

    // Act
    const result = await syncPasskeys(client)

    // Assert
    expect(result.error).toBeNull()
    expect(browser.sendSignal.mock.calls.map(([message]) => message.signalName)).toEqual([
      'allAcceptedCredentials',
      'currentUserDetails',
    ])
  })
})

describe('making passkeys', () => {
  it('adds one automatically with conditional create', async () => {
    // Arrange
    const { client, calls } = fakeClient({})

    // Act
    await addPasskey(client, { automatic: true })

    // Assert
    expect(browser.startRegistration).toHaveBeenCalledWith(
      expect.objectContaining({ useAutoRegister: true }),
    )
    expect(calls[0]?.query).toEqual({ automatic: 'true' })
    expect(calls[1]?.body).toEqual({ response: { id: 'new' }, automatic: true })
  })

  it('signs up from the emailed link and loads the session', async () => {
    // Arrange
    const { client, calls, refetch } = fakeClient({})
    const bad = fakeClient({ '/passkey/sign-up-options': [new Error('INVALID_TOKEN')] })

    // Act
    const result = await signUpWithPasskey(client, { token: 't', name: 'Phone' })
    const refused = await signUpWithPasskey(bad.client, { token: 'old' })

    // Assert
    expect(result.error).toBeNull()
    expect(calls[1]).toMatchObject({
      path: '/sign-up/passkey',
      body: { token: 't', response: { id: 'new' }, name: 'Phone' },
    })
    expect(refetch).toHaveBeenCalledOnce()
    expect(refused.error?.code).toBe('INVALID_TOKEN')
  })
})
