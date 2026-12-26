import { describe, expect, it, vi } from 'vitest'
import {
  type AppStateModule,
  type AppStateStatus,
  addNativePasskey,
  createBiometricLock,
  type LocalAuthModule,
  signInWithNativePasskey,
  watchForeground,
} from '../src/index'

function fakeAppState(): AppStateModule & { emit(state: AppStateStatus): void } {
  const listeners = new Set<(state: AppStateStatus) => void>()
  return {
    currentState: 'active',
    addEventListener: (_type, listener) => {
      listeners.add(listener)
      return { remove: () => listeners.delete(listener) }
    },
    emit: (state) => {
      for (const listener of listeners) listener(state)
    },
  }
}

const localAuth = (success: boolean, enrolled = true): LocalAuthModule => ({
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => enrolled,
  authenticateAsync: vi.fn(async () => ({ success })),
})

describe('watchForeground', () => {
  it('fires once per return to the foreground and stops when told', () => {
    // Arrange
    const appState = fakeAppState()
    const onActive = vi.fn()
    const stop = watchForeground(appState, { onActive })

    // Act
    appState.emit('background')
    appState.emit('active')
    appState.emit('active')
    stop()
    appState.emit('background')
    appState.emit('active')

    // Assert
    expect(onActive).toHaveBeenCalledTimes(1)
  })
})

describe('createBiometricLock', () => {
  it('starts locked and unlocks after the system prompt', async () => {
    // Arrange
    const lock = createBiometricLock({ localAuth: localAuth(true) })

    // Act
    const before = lock.isLocked()
    const unlocked = await lock.unlock('Unlock Acme')

    // Assert
    expect(before).toBe(true)
    expect(unlocked).toBe(true)
    expect(lock.isLocked()).toBe(false)
  })

  it('stays locked when the prompt fails', async () => {
    // Arrange
    const lock = createBiometricLock({ localAuth: localAuth(false) })

    // Act
    await lock.unlock()

    // Assert
    expect(lock.isLocked()).toBe(true)
  })

  it('locks again after a long time in the background, not a short one', async () => {
    // Arrange
    const appState = fakeAppState()
    let clock = 0
    const lock = createBiometricLock({
      localAuth: localAuth(true),
      appState,
      lockAfter: 60,
      now: () => clock,
    })
    const seen: boolean[] = []
    lock.subscribe((locked) => seen.push(locked))
    await lock.unlock()

    // Act
    appState.emit('background')
    clock = 30_000
    appState.emit('active')
    const afterShort = lock.isLocked()
    appState.emit('background')
    clock = 100_000
    appState.emit('active')

    // Assert
    expect(afterShort).toBe(false)
    expect(lock.isLocked()).toBe(true)
    expect(seen).toEqual([false, true])
    lock.dispose()
  })

  it('refuses to fall back to the passcode when that is turned off and nothing is enrolled', async () => {
    // Arrange
    const auth = localAuth(true, false)
    const lock = createBiometricLock({ localAuth: auth, allowPasscode: false })

    // Act
    const unlocked = await lock.unlock()

    // Assert
    expect(unlocked).toBe(false)
    expect(auth.authenticateAsync).not.toHaveBeenCalled()
  })
})

describe('native passkeys', () => {
  function deps(prompt: () => Promise<unknown>) {
    const requests: { path: string; body?: unknown }[] = []
    const refetch = vi.fn(async () => undefined)
    const $fetch = (async (request: { path: string; body?: unknown }) => {
      requests.push(request)
      return { data: { challenge: 'c' }, error: null }
    }) as never
    return {
      requests,
      refetch,
      deps: { $fetch, refetch, passkey: { create: prompt, get: prompt } },
    }
  }

  it('signs in with the native prompt and refreshes the session', async () => {
    // Arrange
    const { deps: d, requests, refetch } = deps(async () => ({ id: 'cred' }))

    // Act
    const result = await signInWithNativePasskey(d)

    // Assert
    expect(result.error).toBeNull()
    expect(requests.map((request) => request.path)).toEqual([
      '/passkey/generate-authenticate-options',
      '/sign-in/passkey',
    ])
    expect(requests[1]?.body).toEqual({ response: { id: 'cred' } })
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('passes a second step and a confirmation with a passkey', async () => {
    // Arrange
    const { deps: d, requests, refetch } = deps(async () => ({ id: 'cred' }))

    // Act
    await signInWithNativePasskey(d, 'two-factor')
    await signInWithNativePasskey(d, 'step-up')

    // Assert
    expect(requests.map((request) => request.path)).toEqual([
      '/passkey/two-factor-options',
      '/passkey/verify-two-factor',
      '/passkey/step-up-options',
      '/passkey/verify-step-up',
    ])
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('reports a cancelled prompt and sends nothing after it', async () => {
    // Arrange
    const { deps: d, requests } = deps(async () => {
      throw new Error('cancelled')
    })

    // Act
    const result = await addNativePasskey(d, 'Phone')

    // Assert
    expect(result.error?.code).toBe('PASSKEY_PROMPT_FAILED')
    expect(requests).toHaveLength(1)
  })
})
