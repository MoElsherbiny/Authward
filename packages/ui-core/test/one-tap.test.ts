import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  accountMenuFlow,
  authPageOneTap,
  resolveAuthPage,
  signInFlow,
  signInOptionsFlow,
} from '../src'
import { fail, fakeClient, ok } from './fake-client'

interface Prompt {
  readonly config: Readonly<Record<string, unknown>> & {
    readonly nonce: string
    readonly callback: (answer: { credential: string }) => void
  }
  readonly listener: (moment: unknown) => void
}

/** Google's script, as the page sees it once loaded. */
function fakeGoogle() {
  let config: Prompt['config']
  const prompts: Prompt[] = []
  const cancel = vi.fn()
  const id = {
    initialize: (given: Prompt['config']) => {
      config = given
    },
    prompt: (listener: Prompt['listener']) => void prompts.push({ config, listener }),
    cancel,
  }
  vi.stubGlobal('google', { accounts: { id } })
  return { prompts, cancel }
}

/** Lets the helper load and pending answers arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(async () => {
  // Loaded once up front, so `settle` never waits for the module itself.
  await import('@authward/client/one-tap')
  vi.stubGlobal('document', {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('signInOptionsFlow.oneTap', () => {
  it('signs in with the token and the nonce, and tells the session store', async () => {
    // Arrange
    const { prompts } = fakeGoogle()
    const client = fakeClient()
    const flow = signInOptionsFlow(client)
    flow.oneTap({ clientId: 'c', autoSelect: true })
    await settle()
    // Act
    prompts[0]?.config.callback({ credential: 'id-token' })
    const during = flow.get()
    await settle()
    // Assert
    expect(prompts[0]?.config).toMatchObject({ client_id: 'c', auto_select: true })
    expect(during).toMatchObject({ status: 'submitting', values: { pending: 'google' } })
    expect(client.requests).toEqual([
      {
        path: '/sign-in/social',
        method: 'POST',
        body: {
          provider: 'google',
          idToken: { token: 'id-token', nonce: prompts[0]?.config.nonce },
        },
      },
    ])
    expect(flow.get()).toMatchObject({ step: 'done', values: { pending: '' } })
    expect(client.sessionChanges()).toBe(1)
  })

  it('does not sign someone straight back in after they sign out', async () => {
    // Arrange
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    })
    const { prompts } = fakeGoogle()
    const client = fakeClient()
    const show = async () => {
      const close = signInOptionsFlow(client).oneTap({ clientId: 'c', autoSelect: true })
      await settle()
      return close
    }
    // Act
    await accountMenuFlow(client).signOut()
    await show()
    prompts[0]?.config.callback({ credential: 'id-token' })
    await settle()
    await show()
    // Assert
    expect(prompts.map(({ config }) => config.auto_select)).toEqual([false, true])
  })

  it('goes on to the second step when the sign-in is challenged', async () => {
    // Arrange
    const { prompts } = fakeGoogle()
    const client = fakeClient()
    client.reply('/sign-in/social', ok({ challenge: 'totp', methods: ['totp'] }))
    const flow = signInOptionsFlow(client)
    flow.oneTap({ clientId: 'c' })
    await settle()
    // Act
    prompts[0]?.config.callback({ credential: 'id-token' })
    await settle()
    // Assert
    expect(flow.get()).toMatchObject({ step: 'two-factor', data: { method: 'totp' } })
    expect(client.sessionChanges()).toBe(0)
  })

  it('shows the usual words when the server refuses', async () => {
    // Arrange
    const { prompts } = fakeGoogle()
    const client = fakeClient()
    client.reply('/sign-in/social', fail('ACCOUNT_NOT_LINKED', 409))
    const flow = signInOptionsFlow(client)
    flow.oneTap({ clientId: 'c' })
    await settle()
    // Act
    prompts[0]?.config.callback({ credential: 'id-token' })
    await settle()
    // Assert
    expect(flow.get()).toMatchObject({
      step: 'options',
      status: 'error',
      error: { message: 'errors.accountNotLinked' },
      values: { pending: '' },
    })
  })

  it.each(['skipped', 'dismissed'])('says nothing when the prompt was %s', async (kind) => {
    // Arrange
    const { prompts } = fakeGoogle()
    const flow = signInOptionsFlow(fakeClient())
    const before = flow.get()
    flow.oneTap({ clientId: 'c' })
    await settle()
    // Act
    prompts[0]?.listener({
      isSkippedMoment: () => kind === 'skipped',
      isDismissedMoment: () => kind === 'dismissed',
      getDismissedReason: () => 'cancel_called',
    })
    await settle()
    // Assert
    expect(flow.get()).toEqual(before)
  })

  it('stays quiet when the script does not load', async () => {
    // Arrange
    const scripts: { onerror?: () => void }[] = []
    vi.stubGlobal('document', {
      createElement: () => ({ remove: () => {} }),
      head: { append: (script: { onerror?: () => void }) => void scripts.push(script) },
    })
    const flow = signInOptionsFlow(fakeClient())
    const before = flow.get()
    flow.oneTap({ clientId: 'c' })
    await settle()
    // Act
    scripts[0]?.onerror?.()
    await settle()
    // Assert
    expect(scripts).toHaveLength(1)
    expect(flow.get()).toEqual(before)
  })

  it('prompts once when a view mounts, unmounts and mounts again, and closes it after', async () => {
    // Arrange
    const { prompts, cancel } = fakeGoogle()
    const flow = signInOptionsFlow(fakeClient())
    // Act
    flow.oneTap({ clientId: 'c' })()
    const stop = flow.oneTap({ clientId: 'c' })
    await settle()
    const cancelledEarly = cancel.mock.calls.length
    stop()
    // Assert
    expect(prompts).toHaveLength(1)
    expect(cancelledEarly).toBe(0)
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('closes the prompt once the password got someone in, and ignores a late answer', async () => {
    // Arrange
    const { prompts, cancel } = fakeGoogle()
    const client = fakeClient()
    client.reply('/sign-in/email', ok({ challenge: 'totp', methods: ['totp'] }))
    const password = signInFlow(client, { email: 'ada@example.com' })
    password.setField('password', 'secret pass')
    const flow = signInOptionsFlow(client)
    flow.oneTap({ clientId: 'c' }, password)
    await settle()
    // Act
    await password.submit()
    prompts[0]?.config.callback({ credential: 'id-token' })
    await settle()
    // Assert
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(client.requests.map((request) => request.path)).toEqual(['/sign-in/email'])
    expect(flow.get().step).toBe('options')
  })

  it('does nothing without a client id or on a server', async () => {
    // Arrange
    const { prompts } = fakeGoogle()
    const flow = signInOptionsFlow(fakeClient())
    // Act
    flow.oneTap(undefined)()
    vi.stubGlobal('document', undefined)
    flow.oneTap({ clientId: 'c' })()
    flow.oneTap({ clientId: 'c' })
    await settle()
    // Assert
    expect(prompts).toEqual([])
  })
})

describe('authPageOneTap', () => {
  it('never signs in by itself where people were asked to sign in again', () => {
    // Arrange
    const oneTap = { clientId: 'c', autoSelect: true }
    const plain = resolveAuthPage('/auth/sign-in', '')
    const again = resolveAuthPage('/auth/sign-in', 'prompt=login')
    if (!plain || !again) throw new Error('no route')
    // Act
    const settings = [plain, again].map((route) => authPageOneTap(route, oneTap))
    // Assert
    expect(settings).toEqual([oneTap, { clientId: 'c', autoSelect: false }])
    expect(authPageOneTap(again, undefined)).toBeUndefined()
  })
})
